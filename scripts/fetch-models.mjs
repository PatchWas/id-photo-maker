// Copies the MediaPipe WASM runtime from node_modules and downloads the two models
// into public/mediapipe/, so the deployed site serves everything itself and never
// calls a third-party server at runtime. Run once before `npm run build`.
import { mkdir, copyFile, writeFile, access } from 'node:fs/promises';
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
