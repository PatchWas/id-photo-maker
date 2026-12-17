# ID Photo Maker (v1)

Browser-only ID photo maker: pick a preset, add a portrait, line the head up with
crown / eye / chin guides, optionally replace the background colour, and export a
single photo or a 4×6 in / A4 print sheet. **No photo ever leaves the device.**

Stack: React 19 + TypeScript + Vite 8 + Tailwind CSS 4. Face landmarks and person
segmentation: MediaPipe Tasks Vision (`@mediapipe/tasks-vision` 1.2.3), on device.

## Run

```bash
npm install
npm run fetch-models   # copies the MediaPipe WASM + downloads 2 models into public/mediapipe/ (~18 MB)
npm run dev            # http://localhost:5173
npm test               # unit tests: framing math, DPI writer, sheet layout, plain-wall mask
npm run build          # type-check + production build into dist/
```

Without `fetch-models` the app still works: it asks the user to drag the head
markers into place and removes the background with the plain-wall method.

## Deploy (static hosting)

- **GitHub Pages** (set up): `.github/workflows/deploy-pages.yml` tests, runs `fetch-models`, builds and publishes `dist/` on every push to `main`. One-time setup: repo Settings → Pages → Source: **GitHub Actions**. Live at https://patchwas.github.io/id-photo-maker/
- **Vercel**: import the repo. `vercel.json` runs `fetch-models` then `build`, output `dist/`.
- **Netlify**: `netlify.toml` does the same.
- The site serves the models and WASM itself, so no third-party request is made at runtime
  (apart from Google Fonts in `index.html`; self-host the fonts if you want zero third parties).

`npm run build:artifact` makes the variant hosted as a Claude artifact (`dist-artifact/`):
it loads MediaPipe from jsDelivr and the models from Google's bucket, and falls back to
manual markers if the host blocks them.

## How it works

| Step | What happens | Files |
|---|---|---|
| 1 Photo type | Presets from `src/data/presets.json` (sourced, see `docs/PRESETS.md`); search, filters, custom size | `steps/PresetStep.tsx`, `lib/presets.ts` |
| 2 Portrait | File upload / drop, live camera (`getUserMedia`), long side scaled to 1600 px for work, original kept | `steps/UploadStep.tsx` |
| 2→3 Detection | Face Landmarker gives eyes (iris), chin, forehead, tilt; segmenter mask gives the crown (top of hair). No AI → default markers the user drags | `lib/detect.ts`, `components/MarkerEditor.tsx` |
| 3 Size & background | `autoFrame` puts head height and eye line in the middle of the preset ranges; drag / pinch / wheel / arrow keys to nudge; background keep or replace with softness + tighten edge controls; before/after | `lib/geometry.ts`, `lib/mask.ts`, `components/Stage.tsx` |
| 4 Adjust | Brightness / contrast, **off by default** | `steps/AdjustStep.tsx` |
| 5 Export | True pixel size (mm × dpi / 25.4), DPI written into PNG pHYs / JPEG JFIF, JPEG quality stepped down to meet `max_file_kb`; 4×6 / A4 sheets with cut guides; pre-export checklist | `lib/render.ts`, `lib/dpi.ts`, `lib/sheet.ts`, `lib/checks.ts` |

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
- 2×2 in photos fit only 2 per 4×6 sheet with the 4 mm margin and 3 mm gap. Decide whether to offer a
  zero-margin layout (6 per sheet) for printers that support borderless.
