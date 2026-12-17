# Third-party notices

Every outside component ID Photo Maker uses or plans to use, with its license as read from
the project's own LICENSE / README / model card on **17 Dec 2026**. Re-check before each release.
Model weights are never committed to this repository; each one is downloaded with its project's
own script or from the URL its project publishes.

## Shipped in the web app (runs in the browser)

| Component | Used for | License (code) | License (model/weights) | Source |
|---|---|---|---|---|
| MediaPipe Tasks Vision (`@mediapipe/tasks-vision`) | Running the face and segmentation models | Apache-2.0 | n/a | https://github.com/google-ai-edge/mediapipe |
| MediaPipe Face Landmarker (`face_landmarker.task`) | Face landmarks, blendshapes, head pose (guidance only, no recognition) | n/a | Apache-2.0 (Google model cards: BlazeFace short range, Face Mesh V2, Blendshape V2) | https://huggingface.co/litert-community/MediaPipe-FaceLandmarker |
| MediaPipe Selfie Segmenter (`selfie_segmenter.tflite`) | Offline background removal fallback | n/a | Apache-2.0 (Google model card) | https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square |
| React, React DOM | UI | MIT | n/a | https://github.com/facebook/react |

Build-only tools (not shipped as code): Vite (MIT), Tailwind CSS (MIT), TypeScript (Apache-2.0), Vitest (MIT).

## Optional local engine (`backend/`, runs on the user's own computer, off by default)

| Component | Used for | License (code) | License (model/weights) | Source |
|---|---|---|---|---|
| HivisionIDPhotos | Person cut-out API | Apache-2.0 | `hivision_modnet.onnx`: released with the repo, no separate license stated (repo is Apache-2.0) | https://github.com/Zeyi-Lin/HivisionIDPhotos |
| MODNet | Matting model (`modnet_photographic_portrait_matting.onnx`) | Apache-2.0 | Apache-2.0 ("code, models, and demos") | https://github.com/ZHKKKe/MODNet |
| mtcnn-runtime | Face detection inside Hivision (MTCNN) | Apache-2.0 | ships with the package | https://github.com/SAKURA-CAT/mtcnn-runtime |
| BiRefNet (lite, `birefnet-v1-lite`) | Optional "high quality hair edges" | MIT | MIT | https://github.com/ZhengPeng7/BiRefNet |
| FastAPI / Starlette / Uvicorn | API server (Hivision dependencies) | MIT / BSD-3-Clause / BSD-3-Clause | n/a | https://github.com/fastapi/fastapi |
| Gradio | Imported by Hivision; analytics turned off | Apache-2.0 | n/a | https://github.com/gradio-app/gradio |
| ONNX Runtime, OpenCV, NumPy | Inference and image handling (Hivision dependencies) | MIT / Apache-2.0 / BSD-3-Clause | n/a | https://github.com/microsoft/onnxruntime |

Refused in the engine: BRIA RMBG-1.4 (non-commercial), RetinaFace weights from Hivision's release (source and license not stated), Face++ (online API, would send photos to another company).

## Optional GPU services (`optional-gpu/`, documented only, not built, off by default)

See [optional-gpu/README.md](optional-gpu/README.md). **Non-commercial or restricted** items are marked.

| Component | Purpose | License (code) | License (weights) | Commercial use | Source |
|---|---|---|---|---|---|
| IC-Light | Studio relighting | Apache-2.0 | CreativeML OpenRAIL-M (use restrictions); default pipeline uses RMBG-1.4, must be swapped for BiRefNet | Restricted | https://github.com/lllyasviel/IC-Light |
| OOTDiffusion | Clothing change | CC BY-NC-SA 4.0 | CC BY-NC-SA 4.0 | **No (non-commercial, share-alike)** | https://github.com/levihsu/OOTDiffusion |
| CatVTON | Clothing change | CC BY-NC-SA 4.0 | CC BY-NC-SA 4.0 (code, checkpoints, demo) | **No (non-commercial, share-alike)** | https://github.com/Zheng-Chong/CatVTON |
| LivePortrait | Experimental head straightening | MIT | MIT, but the official weights bundle InsightFace `buffalo_l` (non-commercial research only) | **No until InsightFace is replaced** | https://github.com/KwaiVGI/LivePortrait |
| FacePoke | Experimental head straightening (built on LivePortrait) | MIT | Same InsightFace issue as LivePortrait | **No until InsightFace is replaced** | https://github.com/jbilcke-hf/FacePoke |

## Not used (by decision)

BRIA RMBG-1.4 (non-commercial), `@imgly/background-removal` (AGPL), InsightFace pretrained models
(non-commercial research only), face-api.js (unmaintained), Face++ (online third-party API), and any
component whose license could not be confirmed.
