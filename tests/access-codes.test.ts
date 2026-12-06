import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACCESS_CODE_ALPHABET,
  generateCode,
  generateAuthPassword,
  isValidAccessCode,
  normalizeCode,
} from '../supabase/functions/_shared/access-codes';

afterEach(() => vi.restoreAllMocks());

describe('participant access credentials', () => {
  it('uses exactly 32 distinct unambiguous symbols for ten-character random codes', () => {
    expect(ACCESS_CODE_ALPHABET).toHaveLength(32);
    expect(new Set(ACCESS_CODE_ALPHABET).size).toBe(32);
    expect(ACCESS_CODE_ALPHABET).not.toMatch(/[01IO]/);
    const codes = Array.from({ length: 128 }, generateCode);
    for (const code of codes) {
      expect(code).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/);
      expect(isValidAccessCode(code)).toBe(true);
    }
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('draws every short-code symbol uniformly from cryptographic random bytes', () => {
    let offset = 0;
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      expect(array).toBeInstanceOf(Uint8Array);
      expect(array?.byteLength).toBe(10);
      const bytes = array as Uint8Array;
      for (let index = 0; index < bytes.length; index++) bytes[index] = offset++ % 256;
      return array;
    });
    const counts = new Map(Array.from(ACCESS_CODE_ALPHABET, (symbol) => [symbol, 0]));
    for (let count = 0; count < 256; count++) {
      for (const symbol of generateCode()) counts.set(symbol, counts.get(symbol)! + 1);
    }
    expect(random).toHaveBeenCalledTimes(256);
    expect([...counts.values()]).toEqual(Array(32).fill(80));
  });

  it('accepts short codes typed in lowercase or pasted with separators', () => {
    const normalized = normalizeCode(' 2ab3c-d4ef5\n');
    expect(normalized).toBe('2AB3CD4EF5');
    expect(isValidAccessCode(normalized)).toBe(true);
  });

  it('preserves login compatibility with already-issued long hexadecimal codes', () => {
    const legacy = '0123456789abcdef0123456789abcdef01234567';
    const pasted = ` ${legacy.match(/.{1,5}/g)!.join('-')}\n`;
    expect(normalizeCode(pasted)).toBe(legacy.toUpperCase());
    expect(isValidAccessCode(normalizeCode(pasted))).toBe(true);
  });

  it.each([
    '',
    '2AB3CD4EF',
    '2AB3CD4EF56',
    '0AB3CD4EF5',
    '1AB3CD4EF5',
    'IAB3CD4EF5',
    'OAB3CD4EF5',
    '2AB3CD4EF!',
    'G'.repeat(40),
    'A'.repeat(39),
    'A'.repeat(41),
  ])('rejects malformed or ambiguous input %j before code lookup', (input) =>
    expect(isValidAccessCode(normalizeCode(input))).toBe(false),
  );

  it('uses independent 256-bit Auth passwords within the 72-byte limit', () => {
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      expect(array).toBeInstanceOf(Uint8Array);
      expect(array?.byteLength).toBe(32);
      (array as Uint8Array).fill(255);
      return array;
    });
    const password = generateAuthPassword();
    expect(random).toHaveBeenCalledOnce();
    expect(password).toBe(`${'ff'.repeat(32)}Aa1!`);
    expect(new TextEncoder().encode(password)).toHaveLength(68);
    expect(password).toMatch(/[a-z]/);
    expect(password).toMatch(/[A-Z]/);
    expect(password).toMatch(/[0-9]/);
    expect(password).toMatch(/[^A-Za-z0-9]/);
  });
});
