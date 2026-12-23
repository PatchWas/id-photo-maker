// Buttons that answer the finger or mouse like glass: a glow follows the pointer, the rim closest to it
// reflects light (neighbours catch some too), and a pressed button swells and stretches the way it is pulled.
// One set of listeners for the whole page. It only sets CSS variables; index.css ("Lit glass") draws them.

const PRESS = 'button:not(:disabled, [aria-disabled="true"]), summary, label.glass';
/** What glows: the button, or only its `.lit` part (an icon, swatch or picture above a caption). */
const LIT = 'button:not(:disabled, [aria-disabled="true"], :has(> .lit)), button:not(:disabled) > .lit, label > .lit, summary, label.glass';
/** How far the light reaches past a button, in px. */
export const REACH = 70;
const VARS = ['--lit', '--gx', '--gy', '--rx', '--ry'];
const PULL_VARS = ['--sx', '--sy', '--tx', '--ty'];

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Light on a box from a pointer at (x, y): brightness 0..1, and where the light comes from (-1..1 each way). */
export function lightOn(b: Box, x: number, y: number) {
  const dx = Math.max(b.left - x, 0, x - b.left - b.width);
  const dy = Math.max(b.top - y, 0, y - b.top - b.height);
  const near = Math.max(0, 1 - Math.hypot(dx, dy) / REACH);
  const side = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    // Neighbours get at most half of it, so the button under the pointer stands out
    lit: dx || dy ? near * near * 0.5 : 1,
    rx: side((x - b.left - b.width / 2) / (b.width / 2)),
    ry: side((y - b.top - b.height / 2) / (b.height / 2)),
  };
}

/** Swell and stretch of a pressed box that is dragged by (dx, dy). It resists more the further it is pulled. */
export function stretch(b: Pick<Box, 'width' | 'height'>, dx: number, dy: number) {
  const give = (d: number) => (8 * d) / (40 + Math.abs(d));
  const tx = give(dx);
  const ty = give(dy);
  // The same few pixels on every size, so a wide button doesn't jump
  const grow = (side: number, along: number, across: number) => 1 + Math.min(0.12, (5 + Math.abs(along) - Math.abs(across) * 0.4) / side);
  return { tx, ty, sx: grow(b.width, tx, ty), sy: grow(b.height, ty, tx) };
}

/** Start following the pointer. Returns a function that stops it. */
export function startGlassTouch(): () => void {
  let at: { x: number; y: number } | null = null;
  let strength = 0;
  let pressed: { el: HTMLElement; x: number; y: number; box: DOMRect } | null = null;
  let raf = 0;
  let lit = new Set<HTMLElement>();
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const clear = (el: HTMLElement, vars: string[]) => vars.forEach((v) => el.style.removeProperty(v));

  function draw() {
    raf = 0;
    const now = new Set<HTMLElement>();
    if (at) {
      const { x, y } = at;
      // Behind an open popup nothing lights up
      const popups = document.querySelectorAll('[aria-modal="true"], dialog[open]');
      const root = popups.length ? popups[popups.length - 1] : document;
      const lights: [HTMLElement, DOMRect, ReturnType<typeof lightOn>][] = [];
      for (const el of root.querySelectorAll<HTMLElement>(LIT)) {
        const b = el.getBoundingClientRect();
        if (!b.width) continue;
        const l = lightOn(b, x, y);
        if (l.lit > 0.01) lights.push([el, b, l]);
      }
      for (const [el, b, l] of lights) {
        now.add(el);
        const s = el.style;
        s.setProperty('--lit', (l.lit * strength).toFixed(3));
        s.setProperty('--gx', `${(x - b.left).toFixed(1)}px`);
        s.setProperty('--gy', `${(y - b.top).toFixed(1)}px`);
        s.setProperty('--rx', l.rx.toFixed(2));
        s.setProperty('--ry', l.ry.toFixed(2));
      }
      if (pressed && !still.matches) {
        const p = stretch(pressed.box, x - pressed.x, y - pressed.y);
        const s = pressed.el.style;
        s.setProperty('--sx', p.sx.toFixed(3));
        s.setProperty('--sy', p.sy.toFixed(3));
        s.setProperty('--tx', `${p.tx.toFixed(1)}px`);
        s.setProperty('--ty', `${p.ty.toFixed(1)}px`);
      }
    }
    // The light fades out where it was, so only its strength goes
    for (const el of lit) if (!now.has(el)) el.style.removeProperty('--lit');
    lit = now;
  }
  const redraw = () => void (raf ||= requestAnimationFrame(draw));

  const light = (x: number, y: number, s: number) => {
    at = { x, y };
    strength = s;
    redraw();
  };
  const dark = () => {
    at = null;
    redraw();
  };
  const release = () => {
    if (!pressed) return;
    clear(pressed.el, PULL_VARS);
    delete pressed.el.dataset.pressed;
    pressed = null;
  };
  const press = (e: PointerEvent) => {
    release();
    if (!e.isPrimary || e.button !== 0) return;
    const el = (e.target as Element).closest?.<HTMLElement>(PRESS);
    // The options of a segmented control stay put: the glass pill moves instead
    if (el && !el.parentElement?.querySelector(':scope > .seg-thumb')) {
      pressed = { el, x: e.clientX, y: e.clientY, box: el.getBoundingClientRect() };
      el.dataset.pressed = '';
    }
    if (el || e.pointerType !== 'touch') light(e.clientX, e.clientY, 1);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return; // touchmove, below
    // Painting or dragging a photo: leave the buttons alone
    if (e.buttons && !pressed && (e.target as Element).closest?.('canvas')) return at ? dark() : undefined;
    light(e.clientX, e.clientY, e.buttons ? 1 : 0.75);
  };
  const up = (e: PointerEvent) => {
    release();
    if (e.pointerType === 'touch') dark();
    else light(e.clientX, e.clientY, 0.75);
  };
  // Once a swipe scrolls the page the browser cancels the pointer, but touchmove goes on: the light keeps following the finger.
  const swipe = (e: TouchEvent) => {
    const p = e.touches[0];
    if (e.touches.length > 1 || (e.target as Element).closest?.('canvas')) return at ? dark() : undefined;
    light(p.clientX, p.clientY, 1);
  };
  const left = (e: PointerEvent) => e.pointerType !== 'touch' && dark();
  const reset = () => {
    release();
    dark();
  };

  // A click may have opened a popup: take the light off what is now behind it
  const settle = () => void setTimeout(redraw, 50);

  const page = document.documentElement;
  const passive = { passive: true } as const;
  addEventListener('pointerdown', press, passive);
  addEventListener('pointermove', move, passive);
  addEventListener('pointerup', up, passive);
  addEventListener('pointercancel', release, passive);
  addEventListener('touchmove', swipe, passive);
  addEventListener('touchend', dark, passive);
  addEventListener('touchcancel', dark, passive);
  addEventListener('click', settle);
  addEventListener('blur', reset);
  page.addEventListener('pointerleave', left);
  return () => {
    cancelAnimationFrame(raf);
    release();
    for (const el of lit) clear(el, VARS);
    removeEventListener('pointerdown', press);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', release);
    removeEventListener('touchmove', swipe);
    removeEventListener('touchend', dark);
    removeEventListener('touchcancel', dark);
    removeEventListener('click', settle);
    removeEventListener('blur', reset);
    page.removeEventListener('pointerleave', left);
  };
}
