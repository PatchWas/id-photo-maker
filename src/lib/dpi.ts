// Write print resolution (DPI) into PNG and JPEG files produced by canvas.toBlob,
// which otherwise save 72 DPI or none. Pure byte manipulation, unit-tested.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];

/** Insert (or replace) a pHYs chunk so the PNG declares `dpi`. */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  if (!PNG_SIG.every((b, i) => png[i] === b)) throw new Error('Not a PNG');
  const ppm = Math.round(dpi / 0.0254); // pixels per metre
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // 'pHYs'
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1; // unit: metre
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));

  // Walk chunks: drop any existing pHYs, insert ours right after IHDR.
  const parts: Uint8Array[] = [png.subarray(0, 8)];
  let off = 8;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  while (off < png.length) {
    const len = view.getUint32(off);
    const type = String.fromCharCode(...png.subarray(off + 4, off + 8));
    const end = off + 12 + len;
    if (type !== 'pHYs') parts.push(png.subarray(off, end));
    if (type === 'IHDR') parts.push(chunk);
    off = end;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Set the JFIF density of a JPEG to `dpi`, adding a JFIF header if there is none. */
export function setJpegDpi(jpg: Uint8Array, dpi: number): Uint8Array {
  if (jpg[0] !== 0xff || jpg[1] !== 0xd8) throw new Error('Not a JPEG');
  const isJfif =
    jpg[2] === 0xff && jpg[3] === 0xe0 && jpg[6] === 0x4a && jpg[7] === 0x46 && jpg[8] === 0x49 && jpg[9] === 0x46 && jpg[10] === 0;
  if (isJfif) {
    const out = jpg.slice();
    out[13] = 1; // units: dots per inch
    out[14] = (dpi >> 8) & 0xff;
    out[15] = dpi & 0xff;
    out[16] = (dpi >> 8) & 0xff;
    out[17] = dpi & 0xff;
    return out;
  }
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02, 0x01,
    (dpi >> 8) & 0xff, dpi & 0xff, (dpi >> 8) & 0xff, dpi & 0xff, 0x00, 0x00,
  ]);
  const out = new Uint8Array(jpg.length + app0.length);
  out.set(jpg.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(jpg.subarray(2), 2 + app0.length);
  return out;
}

/** Read the DPI back (for tests and the export summary). */
export function readDpi(bytes: Uint8Array): number | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    if (bytes[3] === 0xe0 && bytes[13] === 1) return (bytes[14] << 8) | bytes[15];
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 8;
  while (off + 8 <= bytes.length) {
    const len = view.getUint32(off);
    const type = String.fromCharCode(...bytes.subarray(off + 4, off + 8));
    if (type === 'pHYs' && bytes[off + 16] === 1) return Math.round(view.getUint32(off + 8) * 0.0254);
    off += 12 + len;
  }
  return null;
}

/**
 * Grow a JPEG to at least `minBytes` by adding comment (COM) segments after the header.
 * Image data is untouched; this only helps upload forms that reject files below a minimum size.
 */
export function padJpeg(jpg: Uint8Array, minBytes: number): Uint8Array {
  if (jpg[0] !== 0xff || jpg[1] !== 0xd8) throw new Error('Not a JPEG');
  let need = minBytes - jpg.length;
  if (need <= 0) return jpg;
  // Insert after SOI and an APP0 (JFIF) segment if there is one, so JFIF stays first.
  let at = 2;
  if (jpg[2] === 0xff && jpg[3] === 0xe0) at = 4 + ((jpg[4] << 8) | jpg[5]);
  const segs: Uint8Array[] = [];
  while (need > 0) {
    const body = Math.min(65533, Math.max(1, need - 4)); // segment = FF FE + 2 length bytes + body
    const seg = new Uint8Array(4 + body).fill(0x20); // spaces
    seg[0] = 0xff;
    seg[1] = 0xfe;
    seg[2] = (body + 2) >> 8;
    seg[3] = (body + 2) & 0xff;
    segs.push(seg);
    need -= seg.length;
  }
  const total = jpg.length + segs.reduce((n, s) => n + s.length, 0);
  const out = new Uint8Array(total);
  out.set(jpg.subarray(0, at), 0);
  let o = at;
  for (const s of segs) {
    out.set(s, o);
    o += s.length;
  }
  out.set(jpg.subarray(at), o);
  return out;
}
