import { describe, expect, it } from 'vitest';
import { crc32, padJpeg, readDpi, setJpegDpi, setPngDpi } from '../src/lib/dpi';

// 1x1 transparent PNG
const PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);

describe('dpi', () => {
  it('crc32 matches the known value', () => {
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
  });
  it('writes pHYs into PNG', () => {
    const out = setPngDpi(PNG, 300);
    expect(readDpi(out)).toBe(300);
    expect(out.length).toBe(PNG.length + 21);
    // idempotent: replacing keeps one chunk
    expect(setPngDpi(out, 600).length).toBe(out.length);
    expect(readDpi(setPngDpi(out, 600))).toBe(600);
  });
  it('sets JFIF density in JPEG', () => {
    const jfif = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
    expect(readDpi(setJpegDpi(jfif, 300))).toBe(300);
  });
  it('adds a JFIF header when missing', () => {
    const bare = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 2, 0xff, 0xd9]);
    const out = setJpegDpi(bare, 300);
    expect(readDpi(out)).toBe(300);
    expect(out.length).toBe(bare.length + 18);
  });
  it('pads a JPEG to a minimum size with comment segments', () => {
    const jfif = setJpegDpi(new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 2, 0xff, 0xd9]), 300);
    expect(padJpeg(jfif, 10)).toBe(jfif);
    const out = padJpeg(jfif, 150_000);
    expect(out.length).toBeGreaterThanOrEqual(150_000);
    expect(out.length).toBeLessThan(150_010);
    expect(readDpi(out)).toBe(300);
    // JFIF stays first, then a COM marker
    expect([out[2], out[3]]).toEqual([0xff, 0xe0]);
    expect([out[20], out[21]]).toEqual([0xff, 0xfe]);
    expect(Array.from(out.subarray(out.length - 6))).toEqual([0xff, 0xdb, 0, 2, 0xff, 0xd9]);
  });
});
