const EMERGENCY_SHORT_CODES = new Set([
  '100',
  '101',
  '102',
  '108',
  '112',
  '139',
  '144',
  '181',
  '911',
  '999',
  '1090',
  '1091',
  '1098',
  '1930',
  '1947',
  '1977',
  '155260',
]);

/**
 * Returns the matched emergency/short-code token if the input targets a protected emergency or short service code.
 */
export function detectEmergencyOrShortCode(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;
  const strippedPrefix = cleaned.replace(/^(\+91|91|0)/, '');
  const digitsOnly = cleaned.replace(/\D/g, '');
  for (const candidate of [cleaned, strippedPrefix, digitsOnly]) {
    if (EMERGENCY_SHORT_CODES.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Normalizes 10-digit Indian mobile/landline, 0-prefix, 91-prefix, and E.164 inputs while rejecting invalid formats.
 */
export function normalizeToE164(raw: string, defaultCountryCode = '+91'): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /[a-zA-Z]/.test(trimmed)) return null;

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');

  if (!digits || /^0+$/.test(digits)) return null;
  if (detectEmergencyOrShortCode(trimmed)) return null;

  if (hasPlus) {
    if (digits.length >= 10 && digits.length <= 15) {
      if (digits.startsWith('91') && digits.length === 12 && !/^[1-9]/.test(digits.slice(2))) {
        return null;
      }
      return `+${digits}`;
    }
    return null;
  }

  // India default normalization (mobile 6-9 + STD landlines 1-9)
  if (defaultCountryCode === '+91') {
    if (digits.length === 10 && /^[1-9]/.test(digits)) {
      return `+91${digits}`;
    }
    if (digits.length === 11 && digits.startsWith('0') && /^[1-9]/.test(digits.slice(1))) {
      return `+91${digits.slice(1)}`;
    }
    if (digits.length === 12 && digits.startsWith('91') && /^[1-9]/.test(digits.slice(2))) {
      return `+${digits}`;
    }
    return null;
  }

  if (digits.length >= 10 && digits.length <= 15) {
    return `${defaultCountryCode}${digits.length === 10 ? digits : ''}`;
  }
  return null;
}

export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) return '••••';
  const last4 = digits.slice(-4);
  const prefix = phone.startsWith('+') ? phone.slice(0, 3) : '';
  return `${prefix} ••••• ${last4}`.trim();
}
