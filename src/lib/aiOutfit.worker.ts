// Web Worker that runs the AI outfit model (our own U-Net, see training/outfit/) with ONNX
// Runtime Web: on the GPU (WebGPU) where the browser has it, else on the CPU (WebAssembly).
// The model is served by this site itself; the photo never leaves the tab.
import * as ort from 'onnxruntime-web/webgpu';
import { overlay, toInput } from './outfitModel';

interface Manifest {
  dir: string;
  parts: string[];
  bytes: number;
  outfits: string[];
}
type In =
  | { type: 'init'; base: string }
  | { type: 'run'; id: number; rgba: Uint8ClampedArray; mask: Float32Array; keep: Float32Array | null; force: Float32Array | null; w: number; h: number; outfit: number };

const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
let session: ort.InferenceSession | null = null;
let manifest: Manifest | null = null;
let ep: 'webgpu' | 'wasm' = 'wasm';
let base = '';

/** Kept in Cache Storage under the model's version, so a site update doesn't download it again. */
async function openStore(dir: string): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const name = 'idp-outfit-' + dir;
    for (const k of await caches.keys()) if (k.startsWith('idp-outfit-') && k !== name) await caches.delete(k);
    return await caches.open(name);
  } catch {
    return null;
  }
}

async function download(m: Manifest): Promise<Uint8Array> {
  const out = new Uint8Array(m.bytes);
  const store = await openStore(m.dir);
  let at = 0;
  for (const p of m.parts) {
    const url = base + m.dir + '/' + p;
    const hit = await store?.match(url).catch(() => undefined);
    const res = hit ?? (await fetch(url));
    if (!res.ok || !res.body) throw new Error(`model download failed (${res.status})`);
    const saved = hit ? null : store?.put(url, res.clone()).catch(() => {});
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > m.bytes) throw new Error('model file too large');
      out.set(value, at);
      at += value.length;
      if (!hit) post({ type: 'progress', loaded: at, total: m.bytes });
    }
    await saved;
  }
  if (at !== m.bytes) {
    if (typeof caches !== 'undefined') await caches.delete('idp-outfit-' + m.dir).catch(() => {});
    throw new Error('model download incomplete');
  }
  return out;
}

async function create(bytes: Uint8Array, provider: 'webgpu' | 'wasm') {
  ort.env.logLevel = 'error';
  // Several CPU threads only work on a cross-origin-isolated page; elsewhere use one.
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  return ort.InferenceSession.create(bytes, { executionProviders: [provider], graphOptimizationLevel: 'all' });
}

async function init() {
  manifest = await (await fetch(base + 'manifest.json', { cache: 'no-cache' })).json();
  const bytes = await download(manifest!);
  if ('gpu' in navigator && (await navigator.gpu.requestAdapter().catch(() => null))) {
    try {
      session = await create(bytes, 'webgpu');
      ep = 'webgpu';
      return;
    } catch (e) {
      console.warn('AI outfit: WebGPU unavailable, using the CPU', e);
    }
  }
  session = await create(bytes, 'wasm');
  ep = 'wasm';
}

async function infer(x: Float32Array, mask: Float32Array, outfit: number, w: number, h: number): Promise<Float32Array> {
  const oh = new Float32Array(manifest!.outfits.length);
  oh[outfit] = 1;
  const res = await session!.run({
    image: new ort.Tensor('float32', x, [1, 3, h, w]),
    mask: new ort.Tensor('float32', mask, [1, 1, h, w]),
    outfit: new ort.Tensor('float32', oh, [1, oh.length]),
  });
  const out = (await res.out.getData()) as Float32Array;
  res.out.dispose();
  for (let i = 0; i < out.length; i += 997) if (!(Math.abs(out[i]) <= 1.0001)) throw new Error('bad output');
  return out;
}

self.onmessage = async (e: MessageEvent<In>) => {
  const msg = e.data;
  if (msg.type === 'init') {
    base = msg.base;
    try {
      await init();
      post({ type: 'ready', ok: true, ep });
    } catch (err) {
      post({ type: 'ready', ok: false, error: String(err) });
    }
    return;
  }
  try {
    if (!session) throw new Error('not ready');
    const { w, h } = msg;
    const x = toInput(msg.rgba, w, h);
    let out: Float32Array;
    try {
      out = await infer(x, msg.mask, msg.outfit, w, h);
    } catch (err) {
      if (ep !== 'webgpu') throw err;
      // a GPU that gives a broken result: run it on the CPU from now on
      console.warn('AI outfit: GPU run failed, using the CPU', err);
      const bytes = await download(manifest!);
      await session.release().catch(() => {});
      session = await create(bytes, 'wasm');
      ep = 'wasm';
      out = await infer(x, msg.mask, msg.outfit, w, h);
    }
    const rgba = overlay(out, msg.rgba, msg.mask, w, h, msg.keep, msg.force);
    post({ type: 'result', id: msg.id, rgba, ep }, [rgba.buffer]);
  } catch (err) {
    post({ type: 'result', id: msg.id, error: String(err) });
  }
};
