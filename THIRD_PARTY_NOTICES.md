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
| BiRefNet-lite (ONNX export `onnx-community/BiRefNet_lite-ONNX`, revision `de15b22`) | Default background removal (WebGPU) | MIT | MIT (model cards of `ZhengPeng7/BiRefNet_lite` and the ONNX export, read 18 Dec 2026) | https://github.com/ZhengPeng7/BiRefNet |
| ONNX Runtime Web (`onnxruntime-web` 1.31.1) | Running BiRefNet in the browser | MIT | n/a | https://github.com/microsoft/onnxruntime |
| MediaPipe Selfie Segmenter (`selfie_segmenter.tflite`) | Background removal fallback when WebGPU or BiRefNet is unavailable | n/a | Apache-2.0 (Google model card) | https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square |
| React, React DOM | UI | MIT | n/a | https://github.com/facebook/react |

Build-only tools (not shipped as code): Vite (MIT), Tailwind CSS (MIT), TypeScript (Apache-2.0), Vitest (MIT).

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

BRIA RMBG-1.4, RMBG-2.0 and RMBG-3.0 (CC BY-NC 4.0, gated weights; RMBG-3.0 also needs a 32 GB GPU; checked 18 Dec 2026), `@imgly/background-removal` (AGPL), InsightFace pretrained models
(non-commercial research only), face-api.js (unmaintained), Face++ (online third-party API), and any
component whose license could not be confirmed.
