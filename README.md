# ID Photo Maker (v1)

Browser-only ID photo maker: pick a preset, add a portrait, line the head up with
crown / eye / chin guides, optionally replace the background colour, and export a
single photo or an A5 / A4 print sheet. **No photo ever leaves the device.**

Stack: React 19 + TypeScript + Vite 8 + Tailwind CSS 4. Face landmarks, head pose, expression
scores and person segmentation: MediaPipe Tasks Vision (`@mediapipe/tasks-vision` 1.2.3), on device,
in a Web Worker (`src/lib/detect.worker.ts`; falls back to the main thread if a worker can't start).

The app works fully with no backend. Background removal runs in the browser:
1. **BiRefNet-lite** (MIT), fine-tuned by this project on P3M-10k portraits (`training/bg-model`), by default,
   on the GPU through WebGPU with ONNX Runtime Web, in a Web Worker (`src/lib/birefnet.worker.ts`). The
   model downloads the first time a background colour is picked (94 MB where the GPU supports half precision, else 182 MB) and the browser caches it. Tested on an Intel Arc laptop GPU: about 4 s for
   the first photo after loading, then about 3 s per photo.
2. Without WebGPU, or if that model can't load, the **MediaPipe** person model plus the colour-based
   hair edge cleanup.
3. Without either, a plain-wall method.
Planned GPU features are documented, not built, in [optional-gpu/README.md](optional-gpu/README.md);
several of those are **non-commercial**. All outside components and their licenses:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Run

```bash
npm install
pip install -r scripts/requirements.txt   # onnx, used once by fetch-models to adapt BiRefNet for WebGPU (smaller deformable convs, narrower Concat/Split; same output)
npm run fetch-models   # MediaPipe WASM + 2 models into public/mediapipe/ (~18 MB), BiRefNet-lite into public/birefnet/ (~276 MB, in 40 MB parts, from this repo's `bg-model-ft-1` release, checked by SHA-256), the AI outfit model into public/outfit/ (44 MB, `outfit.onnx` (or `outfit.zip`) from this repo's `outfit-model-v1` release; skipped with a warning if missing), and the studio light model into public/relight/ (7 MB, `relight.onnx` from the `relight-model-v3` release; skipped with a warning if missing)
npm run dev            # http://localhost:5173
npm test               # unit tests: framing math, DPI writer, sheet layout, plain-wall mask
npm run build          # type-check + production build into dist/
```

Without `fetch-models` the app still works: it asks the user to drag the head
markers into place and removes the background with the plain-wall method.
The editor's background panel says which method ran.

## Deploy (static hosting)

- **GitHub Pages** (set up): `.github/workflows/deploy-pages.yml` tests, runs `fetch-models`, builds and publishes `dist/` on every push to `main`. One-time setup: repo Settings → Pages → Source: **GitHub Actions**. Live at https://patchwas.github.io/id-photo-maker/
- **Vercel**: import the repo. `vercel.json` runs `fetch-models` then `build`, output `dist/`.
- **Netlify**: `netlify.toml` does the same.
- The site serves the models, WASM and fonts itself, so no third-party request is made at runtime
  (apart from the optional cloud features below).

`npm run build:artifact` makes the variant hosted as a Claude artifact (`dist-artifact/`):
it loads MediaPipe from jsDelivr and the models from Google's bucket, and falls back to
manual markers if the host blocks them.

### Optional cloud outfit

The Outfit tab can offer **Better quality (cloud)**, which runs FLUX.2 [klein] 4B on Cloudflare
Workers AI through a small Worker in `cloud/outfit-worker/`. It sends a
photo off the device, so it is off unless the site is built with the `VITE_CLOUD_OUTFIT_URL`
repository variable, and it asks the user before the first upload. Setup and costs:
[cloud/outfit-worker/README.md](cloud/outfit-worker/README.md).

### Optional AI enhance

The Retouch tab can offer **AI enhance (cloud)**, which makes a soft photo clearer with SeedVR2 3B
on a free Hugging Face ZeroGPU Space (`cloud/enhance-space/`). It also sends a photo off the
device: it shows only when the site is built with the `VITE_CLOUD_ENHANCE_URL` repository
variable, is off by default, asks before the first upload, and is not offered for sizes that
refuse edited photos. Setup: [cloud/enhance-space/README.md](cloud/enhance-space/README.md).

## Loading speed

- The home page is its own small download. The editor, camera and image tools (`src/editor.ts`) load right after it, once the page is idle. Code that only the editor needs should not be imported by `App.tsx` or `HomeScreen.tsx`, or it moves back into the first download; `npm run build` lists the sizes.
- The face tools every photo needs (about 8 MB) start downloading when the site opens. On a slow connection (3G, or under about 5 Mbit/s) or a weak computer (4 processor cores or fewer, or 4 GB of memory or less) they wait until a size is picked. The larger models download only when their option is picked: a background colour (94 MB or more), an AI outfit, Studio light. The limits are in `src/lib/device.ts`.
- Weak computers also get plain frosted glass instead of the bent-edge effect (`src/lib/liquidGlass.ts`).

## Light and dark theme

- The round sun/moon button in the home and size-list headers switches theme (moon in light mode, sun in dark mode). Until it is tapped the app follows the OS setting, live; a tap saves the choice in `localStorage` (`idp.theme`).
- A small blocking script in `index.html` sets `<html data-theme>` before first paint, so there is no white flash. `src/lib/theme.ts` keeps it in sync after that; keep the two in step.
- **Palette:** every UI colour is a semantic token in the `@theme` block of `src/index.css`, written as `light-dark(<light>, <dark>)` (`bg`, `panel`, `track`, `line`, `ink`, `muted`, `brand`, `brand-hover`, `brand-press`, `brand-ink`, `on-fill`, `tint`, `accent`, `ok`, `warn`, `paper`, `shadow`, ...). Change a value there and every `bg-*`, `text-*`, `border-*` utility follows. If you change `bg` or `ink`, also update the two pre-paint colours in `index.html`. Keep body text at 4.5:1 or more against its surface (WCAG AA).
- Colours that stay fixed on purpose: the illustrations' skin, hair and wall colours, the crown/eye/chin guide lines drawn over the photo, the background swatches, and the white print-sheet preview (it shows the real paper).

## How it works

| Screen | What happens | Files |
|---|---|---|
| Home | Hero banner, big tiles (1 inch, 2 inch, passport), quick actions, category tabs (popular, work/study, travel/visa) with preset cards | `screens/HomeScreen.tsx` |
| All sizes | Search, filters and custom size over `src/data/presets.json` | `screens/AllSpecsScreen.tsx`, `lib/presets.ts` |
| Photo sheet | Bottom sheet with drag handle: do/don't examples (own SVG art), compliance notice, Take photo (`getUserMedia`) / Import / drag and drop | `components/BottomSheet.tsx`, `components/PhotoExamples.tsx`, `components/Camera.tsx`, `lib/useFileDrop.ts` |
| Processing | "Printing" popup with a % counter driven by the real stages (load, face tools, detection) | `components/ProcessingDialog.tsx`, `lib/upload.ts`, `lib/detect.ts` |
| Slow edits | The same popup with a magic wand animation and Cancel, while an outfit, AI enhance or studio light is made; the counter is paced by the usual time | `components/EditProgress.tsx`, `lib/editJob.ts` |
| Editor | Spec bar, photo with size rulers, drag / pinch / wheel / arrow keys to position, guides, hold "Original" to compare. Tabs: Size, Background, Retouch (a row of icon tools: face shape, posture, whitening, auto beauty, smart light, makeup, sharpen; **off by default**; tapping posture turns the face and eyes to the camera, straightens the neck, levels the head and evens out the shoulders; only a face or eyes that look far to one side need the head model, which runs on the device), Outfit (AI outfits from an on-device model; optional). "Edit area" refines the cut-out edge | `screens/EditorScreen.tsx`, `lib/geometry.ts`, `lib/mask.ts`, `lib/render.ts`, `lib/posture.ts`, `lib/autoPosture.ts`, `lib/eyes.ts`, `lib/headTurn.ts`, `lib/outfit.ts`, `lib/aiOutfit.ts`, `lib/studioLight.ts` |
| Layout | Top toggle switches to the A5 / A4 print sheet (A4 portrait by default, with a rotate button) preview with copies and cut guides | `lib/sheet.ts` |
| Save | True pixel size (mm × dpi / 25.4), DPI in PNG pHYs / JPEG JFIF, JPEG quality stepped down to meet `max_file_kb`; pre-export checklist | `components/ExportSheet.tsx`, `lib/dpi.ts`, `lib/checks.ts` |
| Where to save | Last step. Chrome and Edge on a computer: pick Desktop (default), Downloads, Documents or Pictures, and the system's save window opens there. Safari, Firefox and phones can't open a chosen folder, so the file goes to the browser's download folder and the step says so | `components/ExportSheet.tsx`, `lib/save.ts` |

**Blurry photos.** After upload the app measures how soft the face is at the size it will be printed (`lib/enhance.ts`, a no-reference blur score). If it looks blurry, a gentle sharpening (unsharp mask on brightness, with a noise gate and a halo limit) switches on by itself, a note says so, and the Retouch tab has the switch and strength slider. It is classic image processing, not AI, so it never invents facial detail. Very blurry photos also get a "please retake" note and a checklist warning. On presets that refuse edited photos it stays off and only suggests a retake. The blur limits in `BLUR` are our own tuned values.

**Retouch tools.** `components/RetouchPanel.tsx` is the icon row and each tool's options; `lib/retouch.ts` does the work with classic image processing on the output pixels, guided by the face landmarks found at upload (no extra model, no upload). The skin tools also use the on-device segmenter to find the neck and ears (`lib/useSkinMap.ts`). Slimming moves only the face: `stillEdges` finds where skin ends beside the face, and hair or wall behind it stays put, with the uncovered strip filled from right next to it. Order: photo and background, sharpening, skin and makeup, face shape, then brightness and contrast. The slider limits and strengths are our own tuned values.

Retouch, Studio light and outfits are labelled "Optional (not for official documents)". On presets whose authority refuses edited photos they start off, show a warning, and the checklist fails the "edits allowed" check if they are used.

Face checks (guidance only, never block export): head turned or chin up/down (from the face
transformation matrix) and eyes closed / mouth open / not neutral (from blendshape scores) show a
"please retake" note and appear in the pre-export checklist. Limits are tunable constants in
`src/config/faceChecks.ts`; they are our own starting values, not official limits. Head roll is still
levelled by rotation (and reported in the checklist); turned heads are never warped.

Compliance rules built in:
- Presets with `digital_edits_allowed: "no"` (US, UK) start with background replacement and
  adjustments off, show a warning, and skip auto-levelling of head tilt. If the user turns an edit
  on anyway, the checklist marks "Edits are allowed" as a problem.
- `uk-passport-digital` (`crop: "do_not_crop"`) exports the original uncropped photo and only checks
  pixel and file size.
- The disclaimer is shown on the preset and export screens. Nothing says "compliant" or "accepted".

Paywall seam (v2): `src/lib/exportGate.ts` → `checkAccess()` is awaited before every export.
It returns `{ allowed: true }` in v1.

i18n: Thai is the default language (`src/i18n/th.ts`), English in `src/i18n/en.ts`. The globe button in the header switches between them and the choice is remembered in localStorage (`idp.lang`). Preset labels and notes come from `presets.json` and stay in English; search also matches Thai words (พาสปอร์ต, วีซ่า, 1 นิ้ว…).

## TODO (verify / decide)

- Crown when there is no segmentation mask is estimated as 32% of the forehead-to-chin length above
  the forehead landmark. Tune on real photos.
- The crown from the mask is the top of the **hair**. UK measures to the crown of the head, not hair.
  Users with high hair should drag the crown marker down. Consider a hair-aware model later.
- Unverified preset values: see the TODO list in `docs/PRESETS.md`.
