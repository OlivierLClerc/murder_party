export const ACCESS_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ACCESS_CODE_LENGTH = 10;

/** Ten unbiased base-32 symbols: 50 random bits, without 0, 1, I or O. */
export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ACCESS_CODE_LENGTH));
  // 256 is divisible by 32, so every symbol has exactly eight possible byte values.
  return Array.from(bytes, (byte) => ACCESS_CODE_ALPHABET[byte & 31]).join('');
}

/** Internal Auth credentials are independent of the short participant access code. */
export function generateAuthPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const random = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  // 256 random bits, plus all password-policy character classes; 68 ASCII bytes.
  return `${random}Aa1!`;
}

export function normalizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/** Validate normalized input; already-issued 40-digit hexadecimal codes remain usable. */
export function isValidAccessCode(code: string): boolean {
  return /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/.test(code) || /^[0-9A-F]{40}$/.test(code);
}
