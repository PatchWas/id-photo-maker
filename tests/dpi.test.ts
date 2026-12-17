import { describe, expect, it } from 'vitest';
import { crc32, readDpi, setJpegDpi, setPngDpi } from '../src/lib/dpi';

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
});
