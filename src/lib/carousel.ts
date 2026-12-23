// Swipe maths for the home page banner.

/** Finger or mouse travel (px) before a press counts as a sideways drag instead of a tap. */
export const DRAG_START = 6;
/** Letting go past this share of the width moves on to the next slide… */
const FAR = 0.2;
/** …and so does a quick flick at this speed (px/ms). */
const FLICK = 0.35;

/** Which way to move when a drag ends: 1 = next slide, -1 = previous, 0 = spring back. Dragging left (dx < 0) shows the next one. */
export function swipeStep(dx: number, velocity: number, width: number): -1 | 0 | 1 {
  if (width <= 0 || dx === 0) return 0;
  const dir = dx < 0 ? 1 : -1;
  const speed = -velocity * dir; // positive while still moving the same way as the drag
  if (speed <= -FLICK) return 0; // flicked back: they changed their mind
  return speed >= FLICK || Math.abs(dx) >= width * FAR ? dir : 0;
}

/** Slide index for any position on the endless track, including negative ones. */
export const wrapIndex = (pos: number, count: number) => ((pos % count) + count) % count;
