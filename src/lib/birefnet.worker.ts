// Web Worker that runs BiRefNet-lite (MIT, github.com/ZhengPeng7/BiRefNet) on the GPU with
// ONNX Runtime Web (WebGPU). It finds the person and the background, with soft hair edges.
// The model and the runtime are served by this site itself; the photo never leaves the tab.
import * as ort from 'onnxruntime-web/webgpu';

export interface MattingConfig {
  /** Absolute URL of the folder with manifest.json and the model parts. */
  modelBase: string;
}
interface Manifest {
  [variant: string]: { dir: string; parts: string[]; bytes: number };
}
type In = { type: 'fetch'; cfg: MattingConfig } | { type: 'init'; cfg: MattingConfig } | { type: 'run'; id: number; image: ImageBitmap };

const N = 1024; // the model's fixed input size
const MEAN = [0.485, 0.456, 0.406],
  STD = [0.229, 0.224, 0.225];
let session: ort.InferenceSession | null = null;
const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/**
 * The model parts are kept in the browser's Cache Storage, under a name tied to the model
 * version (its folder). The normal HTTP cache is dropped every time the site is updated,
 * which would mean downloading ~93 MB again; this copy stays until the model changes.
 */
async function openStore(dir: string): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const name = 'idp-birefnet-' + dir;
    for (const k of await caches.keys()) if (k.startsWith('idp-birefnet-') && k !== name) await caches.delete(k);
    return await caches.open(name);
  } catch {
    return null; // e.g. private window or storage blocked: just download
  }
}

async function download(base: string, dir: string, parts: string[], bytes: number): Promise<Uint8Array> {
  const out = new Uint8Array(bytes);
  const store = await openStore(dir);
  let at = 0;
  for (const p of parts) {
    const url = base + p;
    const hit = await store?.match(url).catch(() => undefined);
    if (hit) {
      const buf = new Uint8Array(await hit.arrayBuffer());
      if (at + buf.length > bytes) {
        await caches.delete('idp-birefnet-' + dir);
        throw new Error('stored model is damaged');
      }
      out.set(buf, at);
      at += buf.length;
      continue; // no progress message: nothing is downloaded
    }
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`model download failed (${res.status})`);
    const saved = store?.put(url, res.clone()).catch(() => {});
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.set(value, at);
      at += value.length;
      post({ type: 'progress', loaded: at, total: bytes });
    }
    await saved;
  }
  if (at !== bytes) {
    await store?.keys().then((ks) => Promise.all(ks.map((k) => store.delete(k)))).catch(() => {});
    throw new Error('model download incomplete');
  }
  return out;
}

/** Set when the GPU reports an error (e.g. a limit the device can't meet): the result can't be trusted. */
let gpuError: string | null = null;

/** The model file, downloaded ahead of time (when the site opens) and kept until the GPU is set up. */
let model: Promise<Uint8Array> | null = null;

async function fetchModel(cfg: MattingConfig): Promise<Uint8Array> {
  const adapter = 'gpu' in navigator ? await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) : null;
  if (!adapter) throw new Error('no-webgpu');
  // Half precision is half the download, where the GPU supports it.
  const f16 = adapter.features.has('shader-f16');
  const variant = f16 ? 'fp16' : 'fp32';
  const manifest: Manifest = await (await fetch(cfg.modelBase + 'manifest.json', { cache: 'no-cache' })).json();
  const m = manifest[variant];
  return download(cfg.modelBase + m.dir + '/', m.dir, m.parts, m.bytes);
}

/**
 * Set up the model on the GPU. This is done only when a photo needs it, not when the
 * site opens: a session made early and left idle (next to MediaPipe starting up) could
 * hang on its first run on some GPUs.
 */
async function init(cfg: MattingConfig) {
  model ??= fetchModel(cfg);
  const bytes = await model;
  model = null; // ONNX Runtime keeps its own copy
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  ort.env.webgpu.powerPreference = 'high-performance';
  // ONNX Runtime makes its own GPU device (with the adapter's real limits); listen to it for errors.
  session = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' });
  const device = await ort.env.webgpu.device;
  device?.addEventListener('uncapturederror', (e) => (gpuError ??= (e as GPUUncapturedErrorEvent).error.message));
  if (gpuError) throw new Error('gpu: ' + gpuError);
}

async function run(image: ImageBitmap): Promise<Float32Array> {
  if (!session) throw new Error('not ready');
  const c = new OffscreenCanvas(N, N);
  const g = c.getContext('2d')!;
  g.drawImage(image, 0, 0, N, N);
  image.close();
  const d = g.getImageData(0, 0, N, N).data;
  const x = new Float32Array(3 * N * N);
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) x[k * N * N + i] = (d[i * 4 + k] / 255 - MEAN[k]) / STD[k];
  const out = await session.run({ input_image: new ort.Tensor('float32', x, [1, 3, N, N]) });
  const logits = (await out.output_image.getData()) as Float32Array;
  out.output_image.dispose();
  if (gpuError) throw new Error('gpu: ' + gpuError);
  const a = new Float32Array(N * N);
  let fg = 0;
  for (let i = 0; i < a.length; i++) {
    const v = 1 / (1 + Math.exp(-logits[i]));
    if (!(v >= 0)) throw new Error('bad output'); // NaN
    a[i] = v;
    fg += v;
  }
  // A person photo is neither all background nor all person: anything else means it went wrong.
  const share = fg / a.length;
  if (share < 0.02 || share > 0.98) throw new Error('implausible matte');
  return a;
}

self.onmessage = async (e: MessageEvent<In>) => {
  const msg = e.data;
  if (msg.type === 'fetch') {
    model ??= fetchModel(msg.cfg);
    model.then(
      () => post({ type: 'fetched', ok: true }),
      (err) => {
        model = null;
        post({ type: 'fetched', ok: false, error: String(err) });
      },
    );
  } else if (msg.type === 'init') {
    try {
      await init(msg.cfg);
      post({ type: 'ready', ok: true });
    } catch (err) {
      post({ type: 'ready', ok: false, error: String(err) });
    }
  } else if (msg.type === 'run') {
    try {
      const data = await run(msg.image);
      post({ type: 'result', id: msg.id, w: N, h: N, data }, [data.buffer]);
    } catch (err) {
      post({ type: 'result', id: msg.id, error: String(err) });
    }
  }
};
