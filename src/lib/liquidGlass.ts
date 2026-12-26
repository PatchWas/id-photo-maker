// Edge refraction for glass controls: what is behind the glass bends near its rim, like a thick lens.
// It is an SVG displacement filter used as a backdrop-filter, which only Chromium browsers draw on a
// backdrop. Everywhere else (Safari, Firefox), on phones and on weak computers, `.glass` in index.css keeps its frosted blur.
import { tooLittleMemory, weakDevice } from './device';

const SVG = 'http://www.w3.org/2000/svg';
/** Strongest shift at the very edge, in CSS px. */
const BEND = 26;
let defs: SVGSVGElement | null = null;
let nextId = 0;
let supported: boolean | undefined;

function canRefract() {
  // userAgentData exists only in Chromium. CSS.supports() can't tell: other browsers accept the syntax and draw nothing.
  return (supported ??= 'userAgentData' in navigator && !tooLittleMemory() && !weakDevice() && !matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches);
}

/**
 * Shift at a point of a rounded rectangle, as a direction and strength in -1..1.
 * 0 in the flat middle; it grows along a quarter circle to 1 at the rim, pointing to the middle.
 */
export function lensShift(x: number, y: number, w: number, h: number, radius: number, bezel: number): [number, number] {
  const r = Math.min(radius, w / 2, h / 2);
  const px = x - w / 2;
  const py = y - h / 2;
  const qx = Math.abs(px) - (w / 2 - r);
  const qy = Math.abs(py) - (h / 2 - r);
  const corner = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = r - corner - Math.min(Math.max(qx, qy), 0); // distance to the rim
  if (inside >= bezel) return [0, 0];
  const t = 1 - Math.max(0, inside) / bezel;
  const k = 1 - Math.sqrt(1 - t * t);
  let nx = 0;
  let ny = 0;
  if (corner > 0) {
    nx = Math.max(qx, 0) / corner;
    ny = Math.max(qy, 0) / corner;
  } else if (qx > qy) nx = 1;
  else ny = 1;
  return [-Math.sign(px) * nx * k, -Math.sign(py) * ny * k];
}

function drawMap(w: number, h: number, radius: number): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const bezel = Math.min(18, Math.min(w, h) / 2);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const [dx, dy] = lensShift(x + 0.5, y + 0.5, w, h, radius, bezel);
      img.data[i] = Math.round(127.5 + dx * 127.5);
      img.data[i + 1] = Math.round(127.5 + dy * 127.5);
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

function node(name: string, attrs: Record<string, string | number>, parent: Element) {
  const el = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent.append(el);
  return el;
}

/** React ref for a `.glass` element: `<button ref={lens} className="glass …">`. */
export function lens(el: HTMLElement | null) {
  if (!el || !canRefract()) return;
  if (!defs) {
    defs = document.createElementNS(SVG, 'svg');
    defs.setAttribute('aria-hidden', 'true');
    defs.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
    document.body.append(defs);
  }
  const id = `lens-${++nextId}`;
  const filter = node('filter', { id, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' }, defs);
  let size = '';
  const update = () => {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    if (!w || !h || size === `${w}x${h}`) return;
    size = `${w}x${h}`;
    for (const [k, v] of Object.entries({ x: 0, y: 0, width: w, height: h })) filter.setAttribute(k, String(v));
    filter.replaceChildren();
    node('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 3, result: 'soft' }, filter);
    node('feImage', { href: drawMap(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0), x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' }, filter);
    node('feDisplacementMap', { in: 'soft', in2: 'map', scale: BEND * 2, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }, filter);
    node('feColorMatrix', { in: 'bent', type: 'saturate', values: 1.6 }, filter);
    el.style.setProperty('--lens', `url(#${id})`);
  };
  const ro = new ResizeObserver(update);
  ro.observe(el);
  return () => {
    ro.disconnect();
    filter.remove();
    el.style.removeProperty('--lens');
  };
}
