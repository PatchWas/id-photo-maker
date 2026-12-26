// Copies the MediaPipe WASM runtime from node_modules and downloads the two models
// into public/mediapipe/, so the deployed site serves everything itself and never
// calls a third-party server at runtime. Run once before `npm run build`.
import { mkdir, copyFile, writeFile, access, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'mediapipe');
const wasmOut = join(out, 'wasm');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');

const MODELS = {
  'face_landmarker.task':
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'selfie_segmenter.tflite':
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
  // hair / background / clothes classes, used by the AI outfit to keep hair on top (Apache-2.0)
  'selfie_multiclass_256x256.tflite':
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite',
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

// BiRefNet-lite (MIT, github.com/ZhengPeng7/BiRefNet), fine-tuned for ID photos on P3M-10k (MIT,
// Li et al., ACM MM 2021) with the training code in training/bg-model (see THIRD_PARTY_NOTICES.md).
// The weights live on a GitHub release of this repo, never in git; each file is checked against its
// SHA-256 (BIREFNET_DIR=/path reads birefnet-ft-fp16.onnx / -fp32.onnx from a local folder instead).
// scripts/prepare_birefnet.py adapts the graph for WebGPU, and the result is split into
// parts of at most 40 MB so every file stays well under static-hosting size limits; the worker
// joins them again.
const RELEASE = 'https://github.com/PatchWas/id-photo-maker/releases/download/bg-model-ft-1';
const BIREFNET = {
  fp16: { url: `${RELEASE}/birefnet-ft-fp16.onnx`, sha256: 'ca756ea867ed283dbba3f88faeecab86ff482688cd4710a193531c5a0361d249' },
  fp32: { url: `${RELEASE}/birefnet-ft-fp32.onnx`, sha256: 'bd3374c755dc6a2fa86f3fac12b1664a90f8241e062757c260ebd9e365c279bd' },
};
const PART = 40 * 1024 * 1024;
// Bump when prepare_birefnet.py changes: the parts go to a new folder, so browsers never mix
// cached parts of an older build with a new manifest, and an old local build is redone.
const PREP = 3;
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
  for (const [variant, { url, sha256 }] of Object.entries(BIREFNET)) {
    let raw0;
    if (process.env.BIREFNET_DIR) raw0 = await readFile(join(process.env.BIREFNET_DIR, url.split('/').pop()));
    else {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
      raw0 = Buffer.from(await res.arrayBuffer());
    }
    const got = createHash('sha256').update(raw0).digest('hex');
    if (got !== sha256) throw new Error(`Checksum mismatch for ${url}: ${got}`);
    // Rewrite the deformable convs (too much memory for a laptop GPU) and the very wide Concat/Split
    // nodes (WebGPU's default limit is 8 storage buffers per shader). Needs Python 3 with
    // `pip install onnx`; the output is the same.
    const raw = join(tmpdir(), `birefnet-${variant}.onnx`);
    const fixed = join(tmpdir(), `birefnet-${variant}-wg.onnx`);
    await writeFile(raw, raw0);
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

// AI outfit model (optional feature, "not for official documents"). Our own model, trained with
// training/outfit/ and published as a release asset of this repository (weights are never
// committed). Checked against its SHA-256. If it can't be fetched the build goes on and the app
// simply doesn't list the AI outfits. OUTFIT_MODEL_FILE=/path/outfit.onnx uses a local copy.
const OUTFIT = {
  // folder name: the model version plus the prepare_outfit.py version (bump either to make
  // browsers fetch the new file)
  version: 'v1-p2',
  // The release asset is outfit.onnx, or outfit.onnx inside outfit.zip (either works).
  urls: [
    'https://github.com/PatchWas/id-photo-maker/releases/download/outfit-model-v1/outfit.onnx',
    'https://github.com/PatchWas/id-photo-maker/releases/download/outfit-model-v1/outfit.zip',
  ],
  sha256: 'afbcc4b145c00253479dcc32d8de91fefd41ac6ffcff5153a5d5173b9fa2b0e0',
  outfits: ['navy_suit', 'black_suit_tie', 'white_shirt'],
};
/** Read one file from a zip archive (stored or deflated), using the central directory. */
function unzipOne(zip, name) {
  let e = zip.length - 22;
  while (e >= 0 && zip.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  let p = zip.readUInt32LE(e + 16);
  for (let i = zip.readUInt16LE(e + 10); i > 0; i--) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip directory');
    const method = zip.readUInt16LE(p + 10),
      csize = zip.readUInt32LE(p + 20),
      nlen = zip.readUInt16LE(p + 28),
      xlen = zip.readUInt16LE(p + 30),
      clen = zip.readUInt16LE(p + 32),
      local = zip.readUInt32LE(p + 42);
    const fname = zip.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (fname.split('/').pop().toLowerCase() !== name) continue;
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + csize);
    if (method === 0) return data;
    if (method === 8) return inflateRawSync(data);
    throw new Error(`unsupported zip method ${method}`);
  }
  throw new Error(`${name} not found in the zip`);
}
const oOut = join(root, 'public', 'outfit');
const oManifest = join(oOut, 'manifest.json');
let haveOutfit = false;
try {
  haveOutfit = JSON.parse(await readFile(oManifest, 'utf8')).dir === OUTFIT.version;
} catch {}
if (haveOutfit) console.log('exists  outfit model');
else {
  try {
    let buf;
    if (process.env.OUTFIT_MODEL_FILE) buf = await readFile(process.env.OUTFIT_MODEL_FILE);
    else {
      const tried = [];
      for (const url of OUTFIT.urls) {
        const res = await fetch(url);
        if (!res.ok) {
          tried.push(`${res.status} ${url}`);
          continue;
        }
        const data = Buffer.from(await res.arrayBuffer());
        buf = url.endsWith('.zip') ? unzipOne(data, 'outfit.onnx') : data;
        break;
      }
      if (!buf) throw new Error(`download failed: ${tried.join(', ')}`);
    }
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256').update(buf).digest('hex');
    if (hash !== OUTFIT.sha256) throw new Error(`checksum mismatch (${hash})`);
    // Work around a WebGPU Conv bug (wrong results unless input channels are a multiple of 4).
    // Needs Python 3 with `pip install onnx`; the output is the same.
    const raw = join(tmpdir(), 'outfit-raw.onnx'),
      fixed = join(tmpdir(), 'outfit-wg.onnx');
    await writeFile(raw, buf);
    execFileSync(process.env.PYTHON || 'python3', [join(root, 'scripts', 'prepare_outfit.py'), raw, fixed], { stdio: 'inherit' });
    buf = await readFile(fixed);
    await rm(raw);
    await rm(fixed);
    await rm(oOut, { recursive: true, force: true });
    await mkdir(join(oOut, OUTFIT.version), { recursive: true });
    const parts = [];
    for (let i = 0; i * PART < buf.length; i++) {
      const name = `part-${String(i).padStart(3, '0')}.bin`;
      await writeFile(join(oOut, OUTFIT.version, name), buf.subarray(i * PART, (i + 1) * PART));
      parts.push(name);
    }
    await writeFile(oManifest, JSON.stringify({ dir: OUTFIT.version, parts, bytes: buf.length, outfits: OUTFIT.outfits }, null, 2));
    console.log('fetched', `outfit model ${(buf.length / 1e6).toFixed(1)} MB in ${parts.length} parts`);
  } catch (e) {
    console.warn(`WARNING: AI outfit model not available (${e.message}). The app will list the drawn outfits only.`);
  }
}

// "Studio light" model (optional feature, "not for official documents"). Our own model, trained
// with training/relight/ and published as a release asset of this repository (never committed).
// It is small (7 MB), so it is one part. If it can't be fetched the build goes on and the Retouch
// tab says Studio light isn't available. RELIGHT_MODEL_FILE=/path/relight.onnx uses a local copy.
const RELIGHT = {
  version: 'v3-p2', // model version + prepare_outfit.py version
  urls: ['https://github.com/PatchWas/id-photo-maker/releases/download/relight-model-v3/relight.onnx'],
  sha256: '4c50d209bc8b176020e503a850f6c5388155304dfed9f1eedfcf952be275a196',
  input: [256, 320],
};
const rOut = join(root, 'public', 'relight');
const rManifest = join(rOut, 'manifest.json');
let haveRelight = false;
try {
  haveRelight = JSON.parse(await readFile(rManifest, 'utf8')).dir === RELIGHT.version;
} catch {}
if (haveRelight) console.log('exists  studio light model');
else {
  try {
    let buf;
    if (process.env.RELIGHT_MODEL_FILE) buf = await readFile(process.env.RELIGHT_MODEL_FILE);
    else {
      const res = await fetch(RELIGHT.urls[0]);
      if (!res.ok) throw new Error(`download failed: ${res.status} ${RELIGHT.urls[0]}`);
      buf = Buffer.from(await res.arrayBuffer());
    }
    const { createHash } = await import('node:crypto');
    const hash = createHash('sha256').update(buf).digest('hex');
    if (hash !== RELIGHT.sha256) throw new Error(`checksum mismatch (${hash})`);
    // the first Conv has 3 input channels: pad it for the WebGPU Conv bug (same output)
    const raw = join(tmpdir(), 'relight-raw.onnx'),
      fixed = join(tmpdir(), 'relight-wg.onnx');
    await writeFile(raw, buf);
    execFileSync(process.env.PYTHON || 'python3', [join(root, 'scripts', 'prepare_outfit.py'), raw, fixed], { stdio: 'inherit' });
    buf = await readFile(fixed);
    await rm(raw);
    await rm(fixed);
    await rm(rOut, { recursive: true, force: true });
    await mkdir(join(rOut, RELIGHT.version), { recursive: true });
    const parts = [];
    for (let i = 0; i * PART < buf.length; i++) {
      const name = `part-${String(i).padStart(3, '0')}.bin`;
      await writeFile(join(rOut, RELIGHT.version, name), buf.subarray(i * PART, (i + 1) * PART));
      parts.push(name);
    }
    await writeFile(rManifest, JSON.stringify({ dir: RELIGHT.version, parts, bytes: buf.length, input: RELIGHT.input }, null, 2));
    console.log('fetched', `studio light model ${(buf.length / 1e6).toFixed(1)} MB`);
  } catch (e) {
    console.warn(`WARNING: studio light model not available (${e.message}). The app will hide Studio light.`);
  }
}

// Head model of the Posture button (optional feature, "not for official documents"): LivePortrait (MIT),
// made ready for browsers with training/posture/export.py and published as a release asset of this repository
// (never committed). Each file in it is checked against its SHA-256. If it can't be fetched the build goes
// on, and the app says the face can't be straightened. POSTURE_ZIP=/path/posture-model.zip uses a local copy.
const POSTURE = {
  version: 'v1',
  url: 'https://github.com/PatchWas/id-photo-maker/releases/download/posture-model-v1/posture-model.zip',
  // in the order they run
  files: {
    motion: '97923252e2cd0c02ae4987b4e412b1cafd41a06bbed23f8f29803e0ace1ab857',
    stitch: '959af86b183e4e21114503b6615ff418efb28e9500501891e50a31c27affa8a7',
    bend: '5723908d459fc1efc15fc2ef7d76e9de6cb5af2dcf9cf275b60f53ec0695bcea',
    middle: 'd348126633331a6f9f96a21fae86bf9513f90496de37263d971e5b40e73f1cdb',
    draw: 'f63d2a9285515687a39ed7d56c4632cb1222e60a293d84a0789e80a178ceeaa3',
  },
};
const pOut = join(root, 'public', 'posture');
const pManifest = join(pOut, 'manifest.json');
let havePosture = false;
try {
  havePosture = JSON.parse(await readFile(pManifest, 'utf8')).dir === POSTURE.version;
} catch {}
if (havePosture) console.log('exists  posture model');
else {
  try {
    await rm(pOut, { recursive: true, force: true });
    await mkdir(join(pOut, POSTURE.version), { recursive: true });
    let zip;
    if (process.env.POSTURE_ZIP) zip = await readFile(process.env.POSTURE_ZIP);
    else {
      const res = await fetch(POSTURE.url);
      if (!res.ok) throw new Error(`download failed: ${res.status} ${POSTURE.url}`);
      zip = Buffer.from(await res.arrayBuffer());
    }
    const manifest = { dir: POSTURE.version, bytes: 0, files: {} };
    for (const [name, sha256] of Object.entries(POSTURE.files)) {
      const buf = unzipOne(zip, `${name}.onnx`);
      const hash = createHash('sha256').update(buf).digest('hex');
      if (hash !== sha256) throw new Error(`checksum mismatch for ${name} (${hash})`);
      manifest.bytes += buf.length;
      manifest.files[name] = [];
      for (let i = 0; i * PART < buf.length; i++) {
        const part = `${name}-${i}.bin`;
        await writeFile(join(pOut, POSTURE.version, part), buf.subarray(i * PART, (i + 1) * PART));
        manifest.files[name].push(part);
      }
    }
    await writeFile(pManifest, JSON.stringify(manifest, null, 2));
    console.log('fetched', `posture model ${(manifest.bytes / 1e6).toFixed(1)} MB`);
  } catch (e) {
    await rm(pOut, { recursive: true, force: true });
    console.warn(`WARNING: posture model not available (${e.message}). The app will not straighten faces.`);
  }
}
