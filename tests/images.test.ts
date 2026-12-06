import { describe, expect, it } from 'vitest';
import { validateImage, MAX_IMAGE_BYTES } from '../src/lib/images';

describe('image upload boundary', () => {
  it('accepts supported small raster images', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp'])
      expect(() => validateImage({ type, size: 1024 })).not.toThrow();
  });
  it('rejects SVG, executable and empty content', () => {
    for (const type of ['image/svg+xml', 'text/html', 'application/octet-stream', ''])
      expect(() => validateImage({ type, size: 1024 })).toThrow();
    expect(() => validateImage({ type: 'image/png', size: 0 })).toThrow();
  });
  it('rejects originals above the memory and bandwidth bound', () => {
    expect(() => validateImage({ type: 'image/jpeg', size: MAX_IMAGE_BYTES + 1 })).toThrow();
  });
});
