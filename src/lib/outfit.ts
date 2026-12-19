// Drawn outfit overlays ("change clothing"). Optional and not for official documents.
// Outfits are vector shapes drawn on the canvas below the chin, sized from the head
// height, so nothing leaves the device and no model is needed.
//
// Local units: origin at the base of the neck, 1 unit = head height (crown to chin), y down.

export type DrawnOutfitId = 'suit' | 'blazer' | 'shirt' | 'polo';
/** Outfits made by the on-device AI model (src/lib/aiOutfit.ts), in the model's own order. */
export const AI_OUTFITS = ['ai_navy', 'ai_black', 'ai_white'] as const;
export type AiOutfitId = (typeof AI_OUTFITS)[number];
export type OutfitId = 'none' | DrawnOutfitId | AiOutfitId;
export const isAiOutfit = (id: OutfitId): id is AiOutfitId => (AI_OUTFITS as readonly string[]).includes(id);

export interface OutfitState {
  id: OutfitId;
  scale: number; // 0.8 .. 1.3
  dy: number; // -0.3 .. 0.3 head heights
}

export const initialOutfit: OutfitState = { id: 'none', scale: 1, dy: 0 };
export const OUTFITS: OutfitId[] = ['none', 'suit', 'blazer', 'shirt', 'polo'];

interface Part {
  d: string;
  fill: string;
  stroke?: string;
  width?: number;
}

const BODY = 'M-1.6 12L-1.6 0.5C-1.25 0.22-0.8 0.12-0.42 0L0.42 0C0.8 0.12 1.25 0.22 1.6 0.5L1.6 12Z';
const SHIRT_V = 'M-0.32-0.06C-0.15 0.05 0.15 0.05 0.32-0.06L0.45 0.1L0 0.8L-0.45 0.1Z';
const COLLAR_L = 'M-0.31-0.08L-0.03 0.2L-0.34 0.33L-0.42 0.05Z';
const COLLAR_R = 'M0.31-0.08L0.03 0.2L0.34 0.33L0.42 0.05Z';
const JACKET = 'M-1.6 12L-1.6 0.5C-1.25 0.22-0.8 0.12-0.4 0.02L0 0.66L0.4 0.02C0.8 0.12 1.25 0.22 1.6 0.5L1.6 12Z';
const LAPEL_L = 'M-0.4 0.02L-0.52 0.26L-0.34 0.34L0 0.66Z';
const LAPEL_R = 'M0.4 0.02L0.52 0.26L0.34 0.34L0 0.66Z';

const PARTS: Record<DrawnOutfitId, Part[]> = {
  suit: [
    { d: SHIRT_V, fill: '#FAFBFD' },
    { d: 'M-0.08 0.06L0.08 0.06L0.06 0.22L-0.06 0.22Z', fill: '#2F3E66' },
    { d: 'M-0.06 0.22L0.06 0.22L0.11 0.62L0 0.72L-0.11 0.62Z', fill: '#34467A' },
    { d: COLLAR_L, fill: '#FFFFFF', stroke: '#D9DEE8', width: 0.012 },
    { d: COLLAR_R, fill: '#FFFFFF', stroke: '#D9DEE8', width: 0.012 },
    { d: JACKET, fill: '#262D3D' },
    { d: LAPEL_L, fill: '#1D2331', stroke: '#3A4358', width: 0.012 },
    { d: LAPEL_R, fill: '#1D2331', stroke: '#3A4358', width: 0.012 },
  ],
  blazer: [
    { d: 'M-0.34-0.06C-0.2 0.22 0.2 0.22 0.34-0.06L0.45 0.1L0 0.8L-0.45 0.1Z', fill: '#FFFFFF' },
    { d: 'M-0.3-0.04C-0.18 0.2 0.18 0.2 0.3-0.04', fill: 'none', stroke: '#DCE1EA', width: 0.02 },
    { d: JACKET, fill: '#2B3A5C' },
    { d: LAPEL_L, fill: '#23304D', stroke: '#3D4E74', width: 0.012 },
    { d: LAPEL_R, fill: '#23304D', stroke: '#3D4E74', width: 0.012 },
  ],
  shirt: [
    { d: BODY, fill: '#F7F8FB', stroke: '#DDE2EA', width: 0.012 },
    { d: 'M-0.28-0.04C-0.12 0.08 0.12 0.08 0.28-0.04L0.06 0.24L-0.06 0.24Z', fill: '#E7EBF2' },
    { d: 'M0 0.24L0 12', fill: 'none', stroke: '#DDE2EA', width: 0.014 },
    { d: 'M-0.012 0.5a0.012 0.012 0 1 0 0.024 0a0.012 0.012 0 1 0-0.024 0M-0.012 0.85a0.012 0.012 0 1 0 0.024 0a0.012 0.012 0 1 0-0.024 0', fill: '#C7CEDA' },
    { d: COLLAR_L, fill: '#FFFFFF', stroke: '#D3D9E3', width: 0.014 },
    { d: COLLAR_R, fill: '#FFFFFF', stroke: '#D3D9E3', width: 0.014 },
  ],
  polo: [
    { d: BODY, fill: '#25324A' },
    { d: 'M-0.07 0.08L0.07 0.08L0.07 0.55L-0.07 0.55Z', fill: '#1E293D', stroke: '#33415E', width: 0.01 },
    { d: 'M-0.3-0.06L-0.06 0.12L-0.32 0.26L-0.4 0.04Z', fill: '#2C3A56', stroke: '#3A4A6B', width: 0.012 },
    { d: 'M0.3-0.06L0.06 0.12L0.32 0.26L0.4 0.04Z', fill: '#2C3A56', stroke: '#3A4A6B', width: 0.012 },
  ],
};

export interface OutfitAnchor {
  crown: { x: number; y: number };
  chin: { x: number; y: number };
}

/** Draw the outfit in output pixels. */
export function drawOutfit(ctx: CanvasRenderingContext2D, a: OutfitAnchor, o: OutfitState) {
  if (o.id === 'none' || isAiOutfit(o.id)) return;
  const vx = a.chin.x - a.crown.x,
    vy = a.chin.y - a.crown.y;
  const u = Math.hypot(vx, vy);
  if (!(u > 4)) return;
  const angle = Math.atan2(-vx, vy); // head tilt
  ctx.save();
  ctx.translate(a.chin.x, a.chin.y);
  ctx.rotate(angle);
  ctx.translate(0, (0.1 + o.dy) * u);
  ctx.scale(u * o.scale, u * o.scale);
  ctx.lineJoin = 'round';
  for (const p of PARTS[o.id as DrawnOutfitId]) {
    const path = new Path2D(p.d);
    if (p.fill !== 'none') {
      ctx.fillStyle = p.fill;
      ctx.fill(path);
    }
    if (p.stroke) {
      ctx.strokeStyle = p.stroke;
      ctx.lineWidth = p.width ?? 0.01;
      ctx.stroke(path);
    }
  }
  ctx.restore();
}

/** Vector parts of an outfit (for small previews). */
const AI_LOOK: Record<AiOutfitId, DrawnOutfitId> = { ai_navy: 'blazer', ai_black: 'suit', ai_white: 'shirt' };
export const outfitParts = (id: OutfitId): Part[] => (id === 'none' ? [] : PARTS[isAiOutfit(id) ? AI_LOOK[id] : id]);
