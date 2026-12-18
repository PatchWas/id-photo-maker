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
type In = { type: 'init'; cfg: MattingConfig } | { type: 'run'; id: number; image: ImageBitmap };

const N = 1024; // the model's fixed input size
const MEAN = [0.485, 0.456, 0.406],
  STD = [0.229, 0.224, 0.225];
let session: ort.InferenceSession | null = null;
let gpuDevice: GPUDevice | null = null;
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

async function init(cfg: MattingConfig) {
  const adapter = 'gpu' in navigator ? await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }) : null;
  if (!adapter) throw new Error('no-webgpu');
  // Half precision is half the download, where the GPU supports it.
  const f16 = adapter.features.has('shader-f16');
  const variant = f16 ? 'fp16' : 'fp32';
  // Ask for what this GPU can really do, not WebGPU's small defaults.
  const want = [
    'maxStorageBuffersPerShaderStage',
    'maxBufferSize',
    'maxStorageBufferBindingSize',
    'maxComputeWorkgroupStorageSize',
    'maxComputeInvocationsPerWorkgroup',
    'maxComputeWorkgroupSizeX',
    'maxComputeWorkgroupSizeY',
    'maxComputeWorkgroupSizeZ',
  ];
  const requiredLimits: Record<string, number> = {};
  const limits = adapter.limits as unknown as Record<string, number>;
  for (const k of want) if (limits[k]) requiredLimits[k] = limits[k];
  const device = await adapter.requestDevice({ requiredFeatures: f16 ? ['shader-f16'] : [], requiredLimits });
  device.addEventListener('uncapturederror', (e) => (gpuError ??= e.error.message));
  ort.env.webgpu.device = device;
  gpuDevice = device;
  const manifest: Manifest = await (await fetch(cfg.modelBase + 'manifest.json', { cache: 'no-cache' })).json();
  const m = manifest[variant];
  const model = await download(cfg.modelBase + m.dir + '/', m.parts, m.bytes);
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  // Keep the result on the GPU and read it back ourselves (see readBack).
  session = await ort.InferenceSession.create(model, {
    executionProviders: ['webgpu'],
    graphOptimizationLevel: 'all',
    preferredOutputLocation: 'gpu-buffer',
  });
  if (gpuError) throw new Error('gpu: ' + gpuError);
}

/** Copy the output from its GPU buffer into a mapped buffer and read it as float32. */
async function readBack(t: ort.Tensor): Promise<Float32Array> {
  if (t.location !== 'gpu-buffer' || !gpuDevice) return (await t.getData()) as Float32Array;
  const bytes = N * N * 4;
  const staging = gpuDevice.createBuffer({ size: bytes, usage: 0x1 | 0x8 /* MAP_READ | COPY_DST */ });
  const enc = gpuDevice.createCommandEncoder();
  enc.copyBufferToBuffer(t.gpuBuffer as GPUBuffer, 0, staging, 0, bytes);
  gpuDevice.queue.submit([enc.finish()]);
  await staging.mapAsync(0x1 /* GPUMapMode.READ */);
  const data = new Float32Array(staging.getMappedRange().slice(0));
  staging.unmap();
  staging.destroy();
  return data;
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
  const logits = await readBack(out.output_image);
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
  if (msg.type === 'init') {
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
