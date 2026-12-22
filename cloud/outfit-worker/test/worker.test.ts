import { describe, expect, it } from 'vitest';
import worker, { OUTFITS, imageSize, promptFor, type Env } from '../src/index';
import { ALL_OUTFITS } from '../../../src/lib/outfit';

// a 4×5 PNG header is enough for the size check
function png(w: number, h: number) {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const v = new DataView(b.buffer);
  v.setUint32(16, w);
  v.setUint32(20, h);
  return b;
}

function env(over: Partial<Env> = {}): Env & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    ALLOWED_ORIGINS: 'https://patchwas.github.io',
    AI: { run: async (model: string, input: unknown) => (calls.push({ model, input }), { image: btoa('\xff\xd8fake') }) } as unknown as Ai,
    ...over,
  };
}

function request(fields: Record<string, string | Blob>, origin = 'https://patchwas.github.io') {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return new Request('https://w.example/outfit', { method: 'POST', body: f, headers: { Origin: origin } });
}
const ok = () => ({ image: new File([png(400, 500)], 'p.png', { type: 'image/png' }), outfit: 'w_navy_blazer', width: '768', height: '960' });

describe('cloud outfit worker', () => {
  it('reads PNG sizes', () => expect(imageSize(png(400, 500))).toEqual({ w: 400, h: 500 }));
  it('uses fixed prompts that keep the face and hair', () => {
    expect(promptFor('ai_navy')).toContain('navy suit');
    expect(promptFor('ai_white')).toContain('collar is crisp');
    expect(promptFor('m_black_tee')).not.toContain('collar is crisp');
    expect(promptFor('t_white_raj')).toContain('Keep the face, hair,');
  });
  it('has a prompt for every outfit the app offers', () => {
    expect(Object.keys(OUTFITS).sort()).toEqual([...ALL_OUTFITS].sort());
  });
  it('still takes the outfit numbers of older app versions', async () => {
    expect((await worker.fetch(request({ ...ok(), outfit: '2' }), env())).status).toBe(200);
  });
  it('returns the model picture for a good request', async () => {
    const e = env();
    const r = await worker.fetch(request(ok()), e);
    expect(r.status).toBe(200);
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://patchwas.github.io');
    expect(e.calls).toHaveLength(1);
  });
  it('refuses other sites, big inputs, bad outfits and sizes', async () => {
    expect((await worker.fetch(request(ok(), 'https://evil.example'), env())).status).toBe(403);
    expect((await worker.fetch(request({ ...ok(), image: new File([png(600, 500)], 'p.png') }), env())).status).toBe(400);
    expect((await worker.fetch(request({ ...ok(), outfit: 'x_free_text' }), env())).status).toBe(400);
    expect((await worker.fetch(request({ ...ok(), width: '2000' }), env())).status).toBe(400);
  });
  it('says when the daily free allowance is used up', async () => {
    const quota = env({ AI: { run: async () => { throw new Error('3036: Account limited: you have used up your daily free allocation of 10,000 neurons'); } } as unknown as Ai });
    const r = await worker.fetch(request(ok()), quota);
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ error: 'quota' });
  });
  it('honours the rate limit', async () => {
    const r = await worker.fetch(request(ok()), env({ LIMITER: { limit: async () => ({ success: false }) } }));
    expect(r.status).toBe(429);
  });
});
