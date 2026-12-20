export interface NormalizedPhoneResult {
  normalized: string;
  valid: boolean;
  reason?: string;
}

const SCIENTIFIC_NOTATION_RE = /^([+-]?\d+(?:\.\d+)?)[eE]([+-]?\d+)$/;
const E164_DIGITS_RE = /^[1-9]\d{8,14}$/;
const ALL_SAME_DIGIT_RE = /^(\d)\1+$/;
const NON_PHONE_PREFIX_RE = /^(web_|tg_)/;

/**
 * Expands simple scientific notation strings (common from Excel numeric cells like `6.28123456789E+12`)
 * without losing integer precision.
 */
function expandScientificNotation(input: string): string {
  const match = SCIENTIFIC_NOTATION_RE.exec(input.trim());
  if (!match) return input;

  const mantissa = match[1].replace(/^\+/, '');
  const exp = Number(match[2]);
  if (!Number.isFinite(exp) || exp < 0 || exp > 30 || mantissa.startsWith('-')) {
    return input;
  }

  const [intPart, fracPart = ''] = mantissa.split('.');
  const digits = `${intPart}${fracPart}`;
  const shift = exp - fracPart.length;

  if (shift >= 0) {
    return `${digits}${'0'.repeat(shift)}`;
  }

  // Fractional remainder: round to integer if it's essentially an integer value
  const splitIdx = digits.length + shift;
  if (splitIdx <= 0) return input;
  return digits.slice(0, splitIdx);
}

/**
 * Normalizes a phone number into E.164 digits without a leading `+` (e.g. `6281234567890`).
 * Handles:
 * - Numeric Excel values and scientific notation (`6.28123E+12`)
 * - Spaces, dashes, parentheses, dots, and leading `+`
 * - International `00` prefix (`0062812...` -> `62812...`)
 * - Indonesian local prefix (`0812...` -> `62812...`)
 * - Common typo (`+620812...` / `620812...` -> `62812...`)
 */
export function normalizePhoneE164(
  raw: unknown,
  defaultCountryCode = '62',
): NormalizedPhoneResult {
  if (raw === null || raw === undefined) {
    return { normalized: '', valid: false, reason: 'Nomor telepon kosong.' };
  }

  let str = '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) {
      return { normalized: '', valid: false, reason: 'Format angka nomor telepon tidak valid.' };
    }
    str = Number.isInteger(raw)
      ? raw.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 0 })
      : expandScientificNotation(raw.toString());
  } else {
    str = expandScientificNotation(String(raw).trim());
  }

  if (!str) {
    return { normalized: '', valid: false, reason: 'Nomor telepon kosong.' };
  }

  const cc = defaultCountryCode.replace(/[^0-9]/g, '') || '62';
  let digits = str.replace(/[^0-9]/g, '');

  if (!digits) {
    return { normalized: '', valid: false, reason: 'Nomor telepon tidak mengandung digit angka.' };
  }

  // Strip international exit prefix `00` (e.g. 0062812...)
  while (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Handle common Indonesia typo: 6208xxx -> 628xxx
  if (digits.startsWith(`${cc}0`)) {
    digits = `${cc}${digits.slice(cc.length + 1)}`;
  } else if (digits.startsWith('0')) {
    // Handle local prefix: 08xxx -> 628xxx
    digits = `${cc}${digits.slice(1)}`;
  } else if (digits.startsWith('8') && digits.length >= 8 && digits.length <= 13) {
    // Handle stripped leading zero from Excel numeric column: 812xxx -> 62812xxx
    digits = `${cc}${digits}`;
  }

  if (!E164_DIGITS_RE.test(digits)) {
    return {
      normalized: digits,
      valid: false,
      reason: 'Panjang nomor harus 9–15 digit dalam format internasional (contoh: 6281234567890).',
    };
  }

  const nationalPart = digits.startsWith(cc) ? digits.slice(cc.length) : digits;
  if (
    ALL_SAME_DIGIT_RE.test(digits) ||
    (nationalPart.length >= 7 && ALL_SAME_DIGIT_RE.test(nationalPart))
  ) {
    return {
      normalized: digits,
      valid: false,
      reason: 'Nomor telepon tidak valid (semua digit berulang).',
    };
  }

  return { normalized: digits, valid: true };
}

/**
 * Preserves synthetic omnichannel identifiers (`web_...`, `tg_...`) while normalizing
 * WhatsApp phone numbers to E.164 digits.
 */
export function normalizeInboundIdentifier(raw: string, defaultCountryCode = '62'): string {
  const trimmed = String(raw ?? '').trim();
  if (NON_PHONE_PREFIX_RE.test(trimmed)) {
    return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
  }
  const result = normalizePhoneE164(trimmed, defaultCountryCode);
  return result.normalized || trimmed.replace(/[^0-9]/g, '');
}

/**
 * Formats a normalized E.164 phone number for human display (adds leading `+`).
 */
export function formatPhoneDisplay(phone?: string | null): string {
  if (!phone) return '';
  const trimmed = phone.trim();
  if (NON_PHONE_PREFIX_RE.test(trimmed)) return trimmed;
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (!digits) return trimmed;
  return `+${digits}`;
}
