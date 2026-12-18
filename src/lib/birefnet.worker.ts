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

async function download(base: string, parts: string[], bytes: number): Promise<Uint8Array> {
  const out = new Uint8Array(bytes);
  let at = 0;
  for (const p of parts) {
    const res = await fetch(base + p);
    if (!res.ok || !res.body) throw new Error(`model download failed (${res.status})`);
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.set(value, at);
      at += value.length;
      post({ type: 'progress', loaded: at, total: bytes });
    }
  }
  if (at !== bytes) throw new Error('model download incomplete');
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
  return download(cfg.modelBase + m.dir + '/', m.parts, m.bytes);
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
