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
| BiRefNet-lite (`ZhengPeng7/BiRefNet_lite`, revision `aa62cd87`), fine-tuned by this project on P3M-10k (`training/bg-model`); weights on the GitHub release `bg-model-ft-1` | Default background removal (WebGPU) | MIT | MIT (model card of `ZhengPeng7/BiRefNet_lite`, read 18 Dec 2026) | https://github.com/ZhengPeng7/BiRefNet |
| P3M-10k dataset (training data for the fine-tuned model only; no images ship with the app) | Fine-tuning data | n/a | MIT (P3M-10k Dataset Release Agreement, read 18 Dec 2026). Citation required: Li, Ma, Zhang, Tao, "Privacy-Preserving Portrait Matting", ACM MM 2021. The agreement also asks users to indemnify the University of Sydney. | https://github.com/JizhiziLi/P3M |
| ONNX Runtime Web (`onnxruntime-web` 1.31.1) | Running BiRefNet, the AI outfit model, the studio light model and the posture model in the browser | MIT | n/a | https://github.com/microsoft/onnxruntime |
| AI outfit model v1 (this project's own, release `outfit-model-v1`) | Optional AI outfit change (off by default, not for official documents) | This repository | Our own weights, trained on synthetic images made with FLUX.2 [klein] 4B (Apache-2.0); see training/outfit/README.md | https://github.com/PatchWas/id-photo-maker/releases/tag/outfit-model-v1 |
| Studio light model v3 (this project's own, release `relight-model-v3`) | Optional "Studio light" in Retouch (off by default, not for official documents) | This repository | Our own weights, trained on synthetic people made with FLUX.2 [klein] 4B and relit by Qwen-Image-Edit-2511 + LoRAs (all Apache-2.0); see training/relight/README.md | https://github.com/PatchWas/id-photo-maker/releases/tag/relight-model-v3 |
| LivePortrait (`KwaiVGI/LivePortrait`: appearance, motion, warping, SPADE and stitching networks), converted for browsers by `training/posture/export.py`; release `posture-model-v1` | Optional posture correction in Retouch (off by default, not for official documents) | MIT (LICENSE of the repository, read 26 Dec 2026) | MIT, Copyright (c) 2024 Kuaishou Visual Generation and Interaction Center. The InsightFace detector that comes with LivePortrait is for non-commercial research only: it is **not** used, converted or shipped here; MediaPipe finds the face instead | https://github.com/KwaiVGI/LivePortrait |
| MediaPipe Multi-class Selfie Segmenter (`selfie_multiclass_256x256.tflite`, version 1) | Checking the background cut-out for missing ears and hair; finding hair and background so AI outfits keep hair on top | n/a | Apache-2.0 (Google model card "MediaPipe Multiclass Segmentation", read 19 Dec 2026) | https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Multiclass%20Segmentation.pdf |
| MediaPipe Selfie Segmenter (`selfie_segmenter.tflite`) | Background removal fallback when WebGPU or BiRefNet is unavailable | n/a | Apache-2.0 (Google model card) | https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square |
| React, React DOM | UI | MIT | n/a | https://github.com/facebook/react |
| Inter and Noto Sans Thai (fonts, from `@fontsource-variable/inter` and `@fontsource-variable/noto-sans-thai` 6.0.0) | Text | n/a | SIL Open Font License 1.1 (package licenses, read 26 Dec 2026; text in `public/font-licenses.txt`) | https://github.com/rsms/inter, https://github.com/notofonts/thai |

Build-only tools (not shipped as code): Vite (MIT), Tailwind CSS (MIT), TypeScript (Apache-2.0), Vitest (MIT).

Development guidance only (not shipped, Markdown files in `.claude/skills/` that Claude reads when working on this
repository): 11 UX design skills by Wondel.ai sp. z o.o. (MIT, read 25 Dec 2026; license text in
`.claude/skills/LICENSE-wondelai.txt`), copied unchanged from `plugins/ux-design/skills` of
https://github.com/wondelai/skills at commit `a776f903bea1f87be70abc8dc23a8ab066906518`.

Training only (not shipped, used in `training/outfit/` to make the AI outfit model, read 17-18 Dec 2026):
FLUX.2 [klein] 4B (`black-forest-labs/FLUX.2-klein-4B`, Apache-2.0; the 9B variant is non-commercial and is not used),
DINOv2-small (`facebook/dinov2-small`, Apache-2.0), MediaPipe Face Landmarker (Apache-2.0), PyTorch (BSD-3-Clause),
diffusers and transformers (Apache-2.0).

Training only (not shipped, used in `training/relight/` to make the studio light model, read 18 Dec 2026):
FLUX.2 [klein] 4B (Apache-2.0), Qwen-Image-Edit-2511 (`Qwen/Qwen-Image-Edit-2511`, Apache-2.0) and its GGUF build
(`unsloth/Qwen-Image-Edit-2511-GGUF`, Apache-2.0), the QIE-2511 Studio-DeLight LoRA (`mario-d-robot/QIE-2511-Studio-DeLight`, Apache-2.0) and the
Qwen-Image-Edit-2511 Lightning LoRA (`lightx2v/Qwen-Image-Edit-2511-Lightning`, Apache-2.0), MediaPipe Face Landmarker (Apache-2.0), PyTorch (BSD-3-Clause),
diffusers, transformers and gguf (Apache-2.0 / MIT).

## Optional cloud services (opt-in, each off unless the site is built with its address)

| Component | Used for | Where it runs | License | Source |
|---|---|---|---|---|
| FLUX.2 [klein] 4B (`@cf/black-forest-labs/flux-2-klein-4b`) | "Better quality (cloud)" outfit change, after the user agrees to send a head-and-shoulders copy of the photo | Cloudflare Workers AI, called by `cloud/outfit-worker` | Apache-2.0 (read 17 Dec 2026; the 9B variant is non-commercial and is not used) | https://huggingface.co/black-forest-labs/FLUX.2-klein-4B, https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/ |
| Cloudflare Turnstile | Bot check before a cloud outfit request (loaded only when the cloud outfit runs) | Cloudflare | Cloudflare service terms | https://developers.cloudflare.com/turnstile/ |
| SeedVR2 3B (`ByteDance-Seed/SeedVR2-3B`; the fp16 files from `numz/SeedVR2_comfyUI`) | "AI enhance (cloud)" in Retouch, after the user agrees to send a head-and-shoulders copy of the photo | Hugging Face ZeroGPU Space, `cloud/enhance-space` | Apache-2.0 (read 22 Dec 2026) | https://huggingface.co/ByteDance-Seed/SeedVR2-3B |
| ComfyUI-SeedVR2_VideoUpscaler (commit `f7362118`) | Inference code for SeedVR2, downloaded by the Space at startup | The same Space | Apache-2.0 (read 22 Dec 2026) | https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler |

## Optional GPU services (`optional-gpu/`, documented only, not built, off by default)

See [optional-gpu/README.md](optional-gpu/README.md). **Non-commercial or restricted** items are marked.

| Component | Purpose | License (code) | License (weights) | Commercial use | Source |
|---|---|---|---|---|---|
| IC-Light | Studio relighting | Apache-2.0 | CreativeML OpenRAIL-M (use restrictions); default pipeline uses RMBG-1.4, must be swapped for BiRefNet | Restricted | https://github.com/lllyasviel/IC-Light |
| OOTDiffusion | Clothing change | CC BY-NC-SA 4.0 | CC BY-NC-SA 4.0 | **No (non-commercial, share-alike)** | https://github.com/levihsu/OOTDiffusion |
| CatVTON | Clothing change | CC BY-NC-SA 4.0 | CC BY-NC-SA 4.0 (code, checkpoints, demo) | **No (non-commercial, share-alike)** | https://github.com/Zheng-Chong/CatVTON |
| LivePortrait | Experimental head straightening (now in the app without InsightFace, see above) | MIT | MIT, but the official weights bundle InsightFace `buffalo_l` (non-commercial research only) | **No until InsightFace is replaced** | https://github.com/KwaiVGI/LivePortrait |
| FacePoke | Experimental head straightening (built on LivePortrait) | MIT | Same InsightFace issue as LivePortrait | **No until InsightFace is replaced** | https://github.com/jbilcke-hf/FacePoke |

## Not used (by decision)

BRIA RMBG-1.4, RMBG-2.0 and RMBG-3.0 (CC BY-NC 4.0, gated weights; RMBG-3.0 also needs a 32 GB GPU; checked 18 Dec 2026), `@imgly/background-removal` (AGPL), InsightFace pretrained models
(non-commercial research only), face-api.js (unmaintained), Face++ (online third-party API), and any
component whose license could not be confirmed.

## Outfit tile pictures

`src/assets/outfits/*.webp` (the outfit buttons other than navy suit, black suit and white shirt) were made
for this project on 22 Dec 2026 with FLUX.2 [klein] 4B (`black-forest-labs/FLUX.2-klein-4B`, Apache-2.0)
from text prompts (clothes on a plain mannequin, no person).

## Example photos

The example photos on the home screen, the photo examples sheet and the outfit tiles (`src/assets/examples/`) were
made with OpenAI's ChatGPT image generation by the project owner on 19 Dec 2026. They show a
fictional person (the outfit tiles show clothes only), not a real individual. Under OpenAI's terms the user owns the output; re-check
those terms before a commercial release.
