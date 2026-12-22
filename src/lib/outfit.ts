// Outfit change ("change clothing"). Optional and not for official documents. Outfits are made
// by the cloud model when the site has one and the user agreed (src/lib/cloudOutfit.ts), or by
// the on-device AI model (src/lib/aiOutfit.ts), which knows only the first three below. This
// file holds the ids, their groups and the small vector pictures used as button fallbacks.

/** Outfits the on-device AI model can make, in the model's own order. */
export const AI_OUTFITS = ['ai_navy', 'ai_black', 'ai_white'] as const;
export type AiOutfitId = (typeof AI_OUTFITS)[number];

export const OUTFIT_GROUPS = ['women', 'men', 'kids', 'thai'] as const;
export type OutfitGroup = (typeof OUTFIT_GROUPS)[number];

/**
 * Every outfit, by group, in button order. The cloud Worker (cloud/outfit-worker) holds the
 * prompt for each id; a test checks the two lists match.
 */
export const OUTFIT_CATALOG = {
  women: ['w_white_blouse', 'w_black_top', 'w_navy_blazer', 'w_blue_shirt', 'w_black_blazer', 'w_cream_knit'],
  men: ['ai_navy', 'ai_black', 'ai_white', 'm_beige_suit', 'm_grey_suit', 'm_stripe_tie', 'm_blue_shirt', 'm_black_tee'],
  kids: ['k_school_shirt', 'k_navy_polo', 'k_school_blazer', 'k_white_tee'],
  thai: ['t_white_raj', 't_navy_raj', 't_cream_silk', 't_pink_silk'],
} as const satisfies Record<OutfitGroup, readonly string[]>;
export type AnyOutfitId = (typeof OUTFIT_CATALOG)[OutfitGroup][number];
export type OutfitId = 'none' | AnyOutfitId;
export const ALL_OUTFITS: AnyOutfitId[] = OUTFIT_GROUPS.flatMap((g) => [...OUTFIT_CATALOG[g]]);
/** Any AI outfit (anything but "none"). */
export const isAiOutfit = (id: OutfitId): id is AnyOutfitId => id !== 'none';
/** Outfits the on-device model can make (the others need the cloud model). */
export const onDevice = (id: OutfitId): id is AiOutfitId => (AI_OUTFITS as readonly string[]).includes(id);
export const groupOf = (id: AnyOutfitId): OutfitGroup => OUTFIT_GROUPS.find((g) => (OUTFIT_CATALOG[g] as readonly string[]).includes(id))!;

export interface OutfitState {
  id: OutfitId;
  /**
   * Make the outfit with the bigger cloud model when the site has one (sends the photo to
   * Cloudflare, only after the user agrees once). On by default unless the user said no.
   */
  cloud: boolean;
}

const CONSENT_KEY = 'idp.cloudOutfitConsent';
/** The user's answer to "send your photo to the cloud?": yes, no, or not asked yet. */
export function cloudConsent(): 'yes' | 'no' | null {
  try {
    const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(CONSENT_KEY);
    return v === '1' ? 'yes' : v === '0' ? 'no' : null;
  } catch {
    return null;
  }
}
export function setCloudConsent(yes: boolean) {
  try {
    localStorage.setItem(CONSENT_KEY, yes ? '1' : '0');
  } catch {
    /* private mode: ask again next time */
  }
}

export const initialOutfit: OutfitState = { id: 'none', cloud: cloudConsent() !== 'no' };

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

// Button pictures. Local units: origin at the base of the neck, 1 unit = head height, y down.
const PARTS: Record<AiOutfitId, Part[]> = {
  ai_black: [
    { d: SHIRT_V, fill: '#FAFBFD' },
    { d: 'M-0.08 0.06L0.08 0.06L0.06 0.22L-0.06 0.22Z', fill: '#2F3E66' },
    { d: 'M-0.06 0.22L0.06 0.22L0.11 0.62L0 0.72L-0.11 0.62Z', fill: '#34467A' },
    { d: COLLAR_L, fill: '#FFFFFF', stroke: '#D9DEE8', width: 0.012 },
    { d: COLLAR_R, fill: '#FFFFFF', stroke: '#D9DEE8', width: 0.012 },
    { d: JACKET, fill: '#262D3D' },
    { d: LAPEL_L, fill: '#1D2331', stroke: '#3A4358', width: 0.012 },
    { d: LAPEL_R, fill: '#1D2331', stroke: '#3A4358', width: 0.012 },
  ],
  ai_navy: [
    { d: 'M-0.34-0.06C-0.2 0.22 0.2 0.22 0.34-0.06L0.45 0.1L0 0.8L-0.45 0.1Z', fill: '#FFFFFF' },
    { d: 'M-0.3-0.04C-0.18 0.2 0.18 0.2 0.3-0.04', fill: 'none', stroke: '#DCE1EA', width: 0.02 },
    { d: JACKET, fill: '#2B3A5C' },
    { d: LAPEL_L, fill: '#23304D', stroke: '#3D4E74', width: 0.012 },
    { d: LAPEL_R, fill: '#23304D', stroke: '#3D4E74', width: 0.012 },
  ],
  ai_white: [
    { d: BODY, fill: '#F7F8FB', stroke: '#DDE2EA', width: 0.012 },
    { d: 'M-0.28-0.04C-0.12 0.08 0.12 0.08 0.28-0.04L0.06 0.24L-0.06 0.24Z', fill: '#E7EBF2' },
    { d: 'M0 0.24L0 12', fill: 'none', stroke: '#DDE2EA', width: 0.014 },
    { d: 'M-0.012 0.5a0.012 0.012 0 1 0 0.024 0a0.012 0.012 0 1 0-0.024 0M-0.012 0.85a0.012 0.012 0 1 0 0.024 0a0.012 0.012 0 1 0-0.024 0', fill: '#C7CEDA' },
    { d: COLLAR_L, fill: '#FFFFFF', stroke: '#D3D9E3', width: 0.014 },
    { d: COLLAR_R, fill: '#FFFFFF', stroke: '#D3D9E3', width: 0.014 },
  ],
};

/** Vector parts of an outfit, for its button picture. */
export const outfitParts = (id: OutfitId): Part[] => (onDevice(id) ? PARTS[id] : []);
