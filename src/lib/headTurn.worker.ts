// Web Worker that redraws a head so that it faces the camera (LivePortrait, see training/posture/), with
// ONNX Runtime Web: on the GPU (WebGPU) where the browser has it, else on the CPU (WebAssembly).
// The model is served by this site itself; the photo never leaves the tab.
import * as ort from 'onnxruntime-web/webgpu';
import { HEAD_SIZE, KEY_POINTS, headPatch, keyPoints, stitched, type HeadMove, type HeadPose } from './headModel';

type Part = 'motion' | 'stitch' | 'bend' | 'middle' | 'draw';
interface Manifest {
  dir: string;
  bytes: number;
  files: Record<Part, string[]>;
}
type In = { base: string; x: Float32Array; move: HeadMove };
type Provider = 'webgpu' | 'wasm';

const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** The model files by part, from Cache Storage (kept under the model's version) or memory where a page has none. */
async function download(base: string): Promise<(part: Part) => Promise<Uint8Array>> {
  const m: Manifest = await (await fetch(base + 'manifest.json', { cache: 'no-cache' })).json();
  let store: Cache | null = null;
  try {
    if (typeof caches !== 'undefined') {
      const name = 'idp-posture-' + m.dir;
      for (const k of await caches.keys()) if (k.startsWith('idp-posture-') && k !== name) await caches.delete(k);
      store = await caches.open(name);
    }
  } catch {
    store = null;
  }
  const memory = new Map<string, Uint8Array>();
  const url = (f: string) => base + m.dir + '/' + f;
  const files = Object.values(m.files).flat();
  let loaded = 0,
    fetched = false;
  for (const f of files) {
    const hit = await store?.match(url(f)).catch(() => undefined);
    if (hit) {
      loaded += Number(hit.headers.get('x-size'));
      continue;
    }
    fetched = true;
    const res = await fetch(url(f));
    if (!res.ok || !res.body) throw new Error(`model download failed (${res.status})`);
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const reader = res.body.getReader();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      post({ type: 'progress', loaded: loaded + size, total: m.bytes });
    }
    loaded += size;
    const blob = new Blob(chunks);
    const kept = await store?.put(url(f), new Response(blob, { headers: { 'x-size': String(size) } })).then(
      () => true,
      () => false, // storage is full
    );
    if (!kept) memory.set(f, new Uint8Array(await blob.arrayBuffer()));
  }
  if (loaded !== m.bytes) {
    if (typeof caches !== 'undefined') await caches.delete('idp-posture-' + m.dir).catch(() => {});
    throw new Error('model download incomplete');
  }
  if (fetched) post({ type: 'progress', loaded, total: m.bytes });
  post({ type: 'working' });
  return async (part) => {
    const all = await Promise.all(
      m.files[part].map(async (f) => {
        const mem = memory.get(f);
        if (mem) return mem;
        const res = await store?.match(url(f));
        if (!res) throw new Error('model file is gone');
        return new Uint8Array(await res.arrayBuffer());
      }),
    );
    if (all.length === 1) return all[0];
    const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0));
    let at = 0;
    for (const a of all) {
      out.set(a, at);
      at += a.length;
    }
    return out;
  };
}

/** Run one part and free it again: together they would need more memory than a phone gives a page. */
async function step(bytes: Uint8Array, provider: Provider, feeds: Record<string, ort.Tensor>): Promise<Record<string, ort.Tensor>> {
  const session = await ort.InferenceSession.create(bytes, { executionProviders: [provider], graphOptimizationLevel: 'all' });
  try {
    const res = await session.run(feeds);
    const out: Record<string, ort.Tensor> = {};
    for (const name of session.outputNames) {
      out[name] = new ort.Tensor('float32', Float32Array.from((await res[name].getData()) as Float32Array), res[name].dims);
      res[name].dispose();
    }
    return out;
  } finally {
    await session.release().catch(() => {});
  }
}

async function draw(file: (p: Part) => Promise<Uint8Array>, provider: Provider, x: Float32Array, move: HeadMove): Promise<Uint8ClampedArray> {
  const image = new ort.Tensor('float32', x, [1, 3, HEAD_SIZE / 2, HEAD_SIZE / 2]);
  const seen = await step(await file('motion'), provider, { image });
  const pose = Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.data])) as unknown as HeadPose;
  const { from, to } = keyPoints(pose, move);
  const n = KEY_POINTS * 3;
  const both = new Float32Array(2 * n);
  both.set(from);
  both.set(to, n);
  const { delta } = await step(await file('stitch'), 'wasm', { x: new ort.Tensor('float32', both, [1, 2 * n]) });
  const points = (p: Float32Array) => new ort.Tensor('float32', p, [1, KEY_POINTS, 3]);
  const { feat } = await step(await file('bend'), provider, { image, from: points(from), to: points(stitched(to, delta.data as Float32Array)) });
  const { half } = await step(await file('middle'), provider, { feat });
  const { out } = await step(await file('draw'), provider, { feat, half });
  const patch = headPatch(out.data as Float32Array, x);
  if (!patch) throw new Error('bad output');
  return patch;
}

self.onmessage = async ({ data }: MessageEvent<In>) => {
  try {
    ort.env.logLevel = 'error';
    // Several CPU threads only work on a cross-origin-isolated page; elsewhere use one.
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    const file = await download(data.base);
    let rgba: Uint8ClampedArray | null = null;
    if ('gpu' in navigator && (await navigator.gpu.requestAdapter().catch(() => null))) {
      try {
        rgba = await draw(file, 'webgpu', data.x, data.move);
      } catch (e) {
        console.warn('Posture: GPU run failed, using the CPU', e);
      }
    }
    rgba ??= await draw(file, 'wasm', data.x, data.move);
    post({ type: 'result', rgba }, [rgba.buffer]);
  } catch (e) {
    post({ type: 'error', error: String(e) });
  }
};
