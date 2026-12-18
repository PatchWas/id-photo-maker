// Copies the MediaPipe WASM runtime from node_modules and downloads the two models
// into public/mediapipe/, so the deployed site serves everything itself and never
// calls a third-party server at runtime. Run once before `npm run build`.
import { mkdir, copyFile, writeFile, access, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'mediapipe');
const wasmOut = join(out, 'wasm');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');

const MODELS = {
  'face_landmarker.task':
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'selfie_segmenter.tflite':
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
};

await mkdir(wasmOut, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
  await copyFile(join(wasmSrc, f), join(wasmOut, f));
  console.log('copied', f);
}
for (const [name, url] of Object.entries(MODELS)) {
  const dest = join(out, name);
  try {
    await access(dest);
    console.log('exists ', name);
    continue;
  } catch {}
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  console.log('fetched', name);
}

// BiRefNet-lite (MIT, github.com/ZhengPeng7/BiRefNet), ONNX export by onnx-community, pinned to
// one revision, adapted for WebGPU by scripts/prepare_birefnet.py. Split into parts of at most 40 MB so every file stays well under static-hosting
// size limits; the worker joins them again.
const BIREFNET_REV = 'de15b22ba131738a16dff04aab8bdf8dc32e3ac1';
const BIREFNET = {
  fp16: `https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/${BIREFNET_REV}/onnx/model_fp16.onnx`,
  fp32: `https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/${BIREFNET_REV}/onnx/model.onnx`,
};
const PART = 40 * 1024 * 1024;
// Bump when prepare_birefnet.py changes: the parts go to a new folder, so browsers never mix
// cached parts of an older build with a new manifest, and an old local build is redone.
const PREP = 2;
const bOut = join(root, 'public', 'birefnet');
const manifestPath = join(bOut, 'manifest.json');
let haveManifest = false;
try {
  haveManifest = JSON.parse(await readFile(manifestPath, 'utf8')).prep === PREP;
} catch {}
if (haveManifest) console.log('exists  birefnet');
else {
  await rm(bOut, { recursive: true, force: true });
  const manifest = { prep: PREP };
  for (const [variant, url] of Object.entries(BIREFNET)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
    // Rewrite the deformable convs (too much memory for a laptop GPU) and the very wide Concat/Split
    // nodes (WebGPU's default limit is 8 storage buffers per shader). Needs Python 3 with
    // `pip install onnx`; the output is the same.
    const raw = join(tmpdir(), `birefnet-${variant}.onnx`);
    const fixed = join(tmpdir(), `birefnet-${variant}-wg.onnx`);
    await writeFile(raw, Buffer.from(await res.arrayBuffer()));
    execFileSync(process.env.PYTHON || 'python3', [join(root, 'scripts', 'prepare_birefnet.py'), raw, fixed], { stdio: 'inherit' });
    const buf = await readFile(fixed);
    await rm(raw);
    await rm(fixed);
    const dir = `${variant}-p${PREP}`;
    await mkdir(join(bOut, dir), { recursive: true });
    const parts = [];
    for (let i = 0; i * PART < buf.length; i++) {
      const name = `part-${String(i).padStart(3, '0')}.bin`;
      await writeFile(join(bOut, dir, name), buf.subarray(i * PART, (i + 1) * PART));
      parts.push(name);
    }
    manifest[variant] = { dir, parts, bytes: buf.length };
    console.log('fetched', `birefnet ${variant}`, `${(buf.length / 1e6).toFixed(1)} MB in ${parts.length} parts`);
  }
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
}
