# Optional GPU services: documented, not built

> **Status: not implemented, off by default.** These need an NVIDIA GPU. None has been tested,
> and none is wired into the app. Several are **non-commercial** (marked below).
> Everything that changes a person's face or clothes is labelled
> **"Optional. Not for official documents"** if it is ever added.

Rules for anything that lands here:
- Each service lives in its own sub-folder with its own Dockerfile, behind a feature flag that is off by default.
- Non-commercial or copyleft code and weights stay inside this folder and are never imported by the web app or `backend/`.
- Weights are downloaded with each project's own script, never committed.
- Like the local engine, a service may only run on `127.0.0.1`.

| Service | Feature | Licence status | Notes from the README (17 Dec 2026) |
|---|---|---|---|
| IC-Light | Studio lighting (prompt like "soft studio lighting") | Code Apache-2.0; weights **CreativeML OpenRAIL-M** (use restrictions) | SD 1.5 based. Default pipeline uses BRIA RMBG-1.4, which is banned here: swap in BiRefNet, as IC-Light's own README suggests. |
| OOTDiffusion | Clothing change | **CC BY-NC-SA 4.0, non-commercial** | Trained on VITON-HD (half-body) and Dress Code (full-body), not head-and-shoulder ID crops. Tested by its authors on Ubuntu 22.04 only. |
| CatVTON | Clothing change | **CC BY-NC-SA 4.0, non-commercial** (code, checkpoints, demo) | SD 1.5 inpainting base. Under 8 GB VRAM at 1024×768 (bf16). Trained on VITON-HD / DressCode. |
| LivePortrait | Head straightening (experimental) | Code and weights MIT, but the official weights include InsightFace `buffalo_l` (**non-commercial research only**) | Must replace InsightFace detection with MediaPipe and confirm it works before any commercial use. Changes the face: show a before/after preview and warn if it looks different. |
| FacePoke | Head straightening (experimental) | MIT, same InsightFace caveat | Built on LivePortrait; CUDA 12.4 / Linux tested only. |

The app's version 1 does lighting and retouching with plain canvas adjustments in the browser
(off by default), and straightens only head roll (rotation). Turned heads or a raised or lowered chin are
never warped: the app asks the user to retake the photo.
