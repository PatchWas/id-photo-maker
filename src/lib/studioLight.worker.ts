// Web Worker for "Studio light": runs our own relight model (training/relight/) with ONNX
// Runtime Web, on the GPU (WebGPU) where the browser has it, else on the CPU (WebAssembly).
// The model only predicts smooth brightness/colour maps; the photo never leaves the tab.
import * as ort from 'onnxruntime-web/webgpu';
import { guidedFilter, resizePlanes } from './lightMath';

interface Manifest {
  dir: string;
  parts: string[];
  bytes: number;
  input: [number, number]; // model input W, H
}
type In = { type: 'init'; base: string } | { type: 'run'; id: number; x: Float32Array; guide: Float32Array; gw: number; gh: number };

const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
let session: ort.InferenceSession | null = null;
let manifest: Manifest | null = null;
let ep: 'webgpu' | 'wasm' = 'wasm';
let base = '';
let bytes: Uint8Array | null = null;

async function download(m: Manifest): Promise<Uint8Array> {
  const out = new Uint8Array(m.bytes);
  let store: Cache | null = null;
  try {
    if (typeof caches !== 'undefined') {
      const name = 'idp-relight-' + m.dir;
      for (const k of await caches.keys()) if (k.startsWith('idp-relight-') && k !== name) await caches.delete(k);
      store = await caches.open(name);
    }
  } catch {
    store = null;
  }
  let at = 0;
  for (const p of m.parts) {
    const url = base + m.dir + '/' + p;
    const hit = await store?.match(url).catch(() => undefined);
    const res = hit ?? (await fetch(url));
    if (!res.ok) throw new Error(`model download failed (${res.status})`);
    if (!hit) await store?.put(url, res.clone()).catch(() => {});
    const buf = new Uint8Array(await res.arrayBuffer());
    if (at + buf.length > m.bytes) throw new Error('model file too large');
    out.set(buf, at);
    at += buf.length;
    post({ type: 'progress', loaded: at, total: m.bytes });
  }
  if (at !== m.bytes) throw new Error('model download incomplete');
  return out;
}

async function create(provider: 'webgpu' | 'wasm') {
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  return ort.InferenceSession.create(bytes!, { executionProviders: [provider], graphOptimizationLevel: 'all' });
}

async function init() {
  manifest = await (await fetch(base + 'manifest.json', { cache: 'no-cache' })).json();
  bytes = await download(manifest!);
  if ('gpu' in navigator && (await navigator.gpu.requestAdapter().catch(() => null))) {
    try {
      session = await create('webgpu');
      ep = 'webgpu';
      return;
    } catch (e) {
      console.warn('Studio light: WebGPU unavailable, using the CPU', e);
    }
  }
  session = await create('wasm');
  ep = 'wasm';
}

async function infer(x: Float32Array): Promise<{ maps: Float32Array; mw: number; mh: number }> {
  const [W, H] = manifest!.input;
  const res = await session!.run({ image: new ort.Tensor('float32', x, [1, 3, H, W]) });
  const t = res.maps;
  const maps = (await t.getData()) as Float32Array;
  const [, c, mh, mw] = t.dims as number[];
  t.dispose();
  if (c !== 6) throw new Error('unexpected model output');
  for (let i = 0; i < maps.length; i += 97) if (!Number.isFinite(maps[i]) || Math.abs(maps[i]) > 10) throw new Error('bad output');
  return { maps, mw, mh };
}

self.onmessage = async (e: MessageEvent<In>) => {
  const msg = e.data;
  if (msg.type === 'init') {
    base = msg.base;
    try {
      await init();
      post({ type: 'ready', ok: true, ep, input: manifest!.input });
    } catch (err) {
      post({ type: 'ready', ok: false, error: String(err) });
    }
    return;
  }
  try {
    if (!session) throw new Error('not ready');
    let out;
    try {
      out = await infer(msg.x);
    } catch (err) {
      if (ep !== 'webgpu') throw err;
      console.warn('Studio light: GPU run failed, using the CPU', err);
      await session.release().catch(() => {});
      session = await create('wasm');
      ep = 'wasm';
      out = await infer(msg.x);
    }
    const { gw, gh, guide } = msg;
    const up = resizePlanes(out.maps, 6, out.mw, out.mh, gw, gh);
    // line the smooth maps up with the photo's edges (hair, shoulders) so no halos show
    const r = Math.max(2, Math.round(Math.max(gw, gh) / 60));
    const maps = new Float32Array(6 * gw * gh);
    for (let k = 0; k < 6; k++) maps.set(guidedFilter(guide, up.subarray(k * gw * gh, (k + 1) * gw * gh), gw, gh, r, 1e-3), k * gw * gh);
    post({ type: 'result', id: msg.id, maps, ep }, [maps.buffer]);
  } catch (err) {
    post({ type: 'result', id: msg.id, error: String(err) });
  }
};
