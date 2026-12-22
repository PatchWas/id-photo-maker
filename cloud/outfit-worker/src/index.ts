// ID Photo Maker: cloud AI outfit (opt-in). The app sends a small head-and-shoulders picture;
// this Worker asks FLUX.2 [klein] 4B (Apache-2.0) on Cloudflare Workers AI to change the
// clothes, and returns the new picture. Nothing is stored here. Prompts are fixed: callers pick
// an outfit, not free text, so the Worker can't be used as a general image generator.

export interface Env {
  AI: Ai;
  /** Rate limiter binding (per IP), see wrangler.toml. */
  LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Comma-separated origins allowed to call this Worker, e.g. https://patchwas.github.io */
  ALLOWED_ORIGINS?: string;
  /** Cloudflare Turnstile secret (wrangler secret put TURNSTILE_SECRET). Unset = no bot check. */
  TURNSTILE_SECRET?: string;
}

const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const MAX_INPUT_SIDE = 511; // Workers AI: input images must be smaller than 512×512
const MAX_INPUT_BYTES = 1_500_000;
const MAX_OUTPUT_SIDE = 1024;

const COLLAR = ' The shirt collar is crisp and well pressed, with two sharp symmetrical points that sit neatly around the neck.';
// Hair stays as it is: the app keeps the user's own hair on top of the new clothes.
const KEEP = ' Keep the face, hair, expression, pose, lighting and the background exactly the same.';

/**
 * Each outfit the app offers (src/lib/outfit.ts OUTFIT_CATALOG): the words after "clothes to",
 * and whether it has a shirt collar (then the prompt asks for a crisp one).
 */
export const OUTFITS: Record<string, [string, boolean]> = {
  w_white_blouse: ["a plain white collared blouse with a neat pointed collar", true],
  w_black_top: ["a plain black fitted round-neck top", false],
  w_navy_blazer: ["a tailored navy women's blazer over a plain white collared blouse", true],
  w_blue_shirt: ["a plain light blue collared button-up shirt", true],
  w_black_blazer: ["a tailored black women's blazer over a plain black round-neck top", false],
  w_cream_knit: ["a soft cream round-neck fine-knit sweater", false],
  ai_navy: ["a tailored dark navy suit jacket with clean notched lapels over a plain white collared shirt, no tie", true],
  ai_black: ["a tailored black suit jacket with clean notched lapels over a plain white collared shirt with a dark navy tie", true],
  ai_white: ["a plain white collared button-up shirt with no jacket and no tie", true],
  m_beige_suit: ["a tailored beige suit jacket with notched lapels over a plain white collared shirt with a dark brown tie", true],
  m_grey_suit: ["a tailored charcoal grey suit jacket with notched lapels over a plain white collared shirt, no tie", true],
  m_stripe_tie: ["a tailored dark navy suit jacket with notched lapels over a plain white collared shirt with a navy and white diagonal striped tie", true],
  m_blue_shirt: ["a plain light blue collared button-up shirt with no jacket and no tie", true],
  m_black_tee: ["a plain black crew-neck T-shirt", false],
  k_school_shirt: ["a plain white short-sleeved school uniform shirt", true],
  k_navy_polo: ["a plain navy blue polo shirt", true],
  k_school_blazer: ["a navy school blazer over a plain white collared shirt with a red tie", true],
  k_white_tee: ["a plain white crew-neck T-shirt", false],
  t_white_raj: ["a white Thai traditional Raj pattern jacket with a short stand-up mandarin collar and five small gold buttons down the front", false],
  t_navy_raj: ["a dark navy Thai traditional Raj pattern jacket with a short stand-up mandarin collar and five small gold buttons down the front", false],
  t_cream_silk: ["a cream Thai silk blouse with a short stand-up mandarin collar and small fabric knot buttons", false],
  t_pink_silk: ["a soft pink Thai silk blouse with a round neck and a subtle woven pattern", false],
};
/** Outfit numbers sent by app versions before outfit ids (22 Dec 2026). */
const LEGACY = ['ai_navy', 'ai_black', 'ai_white'];

export function promptFor(outfit: string): string {
  const [what, collar] = OUTFITS[outfit];
  return `Change the person's clothes to ${what}.` + (collar ? COLLAR : '') + KEEP;
}

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS || 'https://patchwas.github.io').split(',').map((s) => s.trim());
  const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return ok
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
    : {};
}

const fail = (status: number, error: string, headers: Record<string, string>) =>
  new Response(JSON.stringify({ error }), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

/** Width and height of a PNG or JPEG, from its header. */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) {
    const v = new DataView(b.buffer, b.byteOffset);
    return { w: v.getUint32(16), h: v.getUint32(20) };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1],
        len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + len;
    }
  }
  return null;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: h['Access-Control-Allow-Origin'] ? 204 : 403, headers: h });
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/outfit') return fail(404, 'not found', h);
    if (!h['Access-Control-Allow-Origin']) return fail(403, 'origin not allowed', h);

    const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (env.LIMITER && !(await env.LIMITER.limit({ key: ip })).success) return fail(429, 'too many requests', h);

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return fail(400, 'expected a form', h);
    }
    const image = form.get('image');
    const asked = String(form.get('outfit') ?? '');
    const outfit = /^\d$/.test(asked) ? (LEGACY[Number(asked)] ?? '') : asked;
    const width = Number(form.get('width')),
      height = Number(form.get('height'));
    if (!(image instanceof File) || image.size > MAX_INPUT_BYTES) return fail(400, 'bad image', h);
    if (!Object.hasOwn(OUTFITS, outfit)) return fail(400, 'bad outfit', h);
    const okSide = (v: number) => Number.isInteger(v) && v >= 256 && v <= MAX_OUTPUT_SIDE && v % 16 === 0;
    if (!okSide(width) || !okSide(height)) return fail(400, 'bad size', h);
    const bytes = new Uint8Array(await image.arrayBuffer());
    const size = imageSize(bytes);
    if (!size || size.w > MAX_INPUT_SIDE || size.h > MAX_INPUT_SIDE) return fail(400, 'image must be PNG or JPEG under 512×512', h);

    if (env.TURNSTILE_SECRET) {
      const check = new FormData();
      check.append('secret', env.TURNSTILE_SECRET);
      check.append('response', String(form.get('turnstile') ?? ''));
      check.append('remoteip', ip);
      const r = (await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: check })).json()) as { success?: boolean };
      if (!r.success) return fail(403, 'bot check failed', h);
    }

    const ai = new FormData();
    ai.append('prompt', promptFor(outfit));
    ai.append('width', String(width));
    ai.append('height', String(height));
    ai.append('seed', String(1000 + Object.keys(OUTFITS).indexOf(outfit)));
    ai.append('input_image_0', new Blob([bytes], { type: image.type || 'image/png' }), 'photo');
    const body = new Response(ai);
    let out: { image?: string };
    try {
      out = (await env.AI.run(MODEL, { multipart: { body: body.body, contentType: body.headers.get('content-type')! } } as never)) as { image?: string };
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      // 3036: the account's daily free allowance (10,000 neurons) is used up; resets 00:00 UTC.
      // The app then uses its on-device model until the next day.
      if (/\b3036\b|daily free allocation|neurons/i.test(msg)) return fail(429, 'quota', h);
      // 3040: Workers AI is out of capacity for a moment.
      if (/\b3040\b|capacity/i.test(msg)) return fail(503, 'busy', h);
      return fail(502, `model failed: ${msg}`.slice(0, 200), h);
    }
    if (!out?.image) return fail(502, 'model returned no image', h);
    const bin = Uint8Array.from(atob(out.image), (c) => c.charCodeAt(0));
    return new Response(bin, { headers: { ...h, 'Content-Type': bin[0] === 0x89 ? 'image/png' : 'image/jpeg', 'Cache-Control': 'no-store' } });
  },
};
