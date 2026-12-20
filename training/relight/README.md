# Studio light model: training on a free Kaggle GPU

The app's optional "Studio light" (Retouch tab, off by default, not for official documents) runs the
`relight.onnx` this notebook makes. It is published as the release asset `relight-model-v<N>` of this
repository (weights are never committed) and `npm run fetch-models` downloads it and checks its SHA-256.
To ship a new version: upload `relight.onnx` to a new release, then update `RELIGHT` in
`scripts/fetch-models.mjs` (version, URL, sha256). The app code does not change.

Only synthetic people (made by FLUX.2 klein) are used. No real photos go to Kaggle.

## Run
1. Kaggle > Create > New Notebook > File > Import Notebook > upload `relight-model.ipynb`.
2. Right-hand panel > Session options: Accelerator = GPU T4 x2, Internet = On.
3. If you already ran it once: right panel > Add Input > Your Work > Notebooks > pick the earlier version.
   The 600 practice photos are then reused instead of made again.
4. Optional first check: in the last code cell set `QUICK = True` (about 1 hour).
5. Save Version > Save & Run All (Commit) > Save. It runs in the background; you can close the browser.
6. When the version shows "Complete", open it > Output and download:
   relight.onnx, relight.json, results.jpg, teacher_check.jpg, relight_G.pt and run.log.
7. Send those files back in the thread.

## What it does
- Makes up to 600 synthetic people in bad light (harsh sun, window shadow, overhead office light, flash, tungsten).
- Teacher: Qwen-Image-Edit-2511 (3-bit GGUF) + Studio-DeLight LoRA + Lightning 4-step LoRA relights each one to even studio light.
- Checks each pair (same face in the same place, light really changed) and drops bad ones.
- Trains a tiny model (about 2M parameters) that outputs smooth brightness/colour maps. It cannot change facial features.
- Exports relight.onnx for the browser, plus results.jpg (input, our model, teacher) on held-out people.

## Licenses (checked 18 Dec 2026)
FLUX.2 klein 4B, Qwen-Image-Edit-2511 and its unsloth GGUF build, QIE-2511-Studio-DeLight, Qwen-Image-Edit-2511-Lightning,
MediaPipe Face Landmarker: all Apache-2.0. None of them is shipped; only our own trained model is.

## Limits
Free tier: about 30 GPU hours a week, 12 hours per run (check Kaggle's current limits).

## 18 Dec fix
Kaggle's T4 has no bfloat16, and Qwen-Image overflows float16 (blank images). The script now runs every matrix multiply in
float16 on a scaled-down input and keeps everything else in float32. Tested on CPU: same result as the bfloat16 run.

## The model the app runs
- Input `image` [1,3,320,256]: the photo resized to 256x320, RGB scaled to -1..1.
- Output `maps` [1,6,80,64]: gain (RGB) and bias (RGB). New colour = old colour x gain + bias.
- The app upsamples the maps with a guided filter (no halos at hair and shoulders), applies them at the
  chosen strength (default 60%: gain' = 1 + s(gain-1), bias' = s*bias) and only to the person.

v2 (19 Dec 2026): 600 pairs, 25.8k steps. Good on colour casts and side shadows; on photos that are
already well lit it can over-brighten and tint hair reddish, and it can leave blotches on bright clothes.

v3 result (run 20 Dec 2026, shipped as release `relight-model-v3`): 1468 training pairs (484 well lit), warm start
from v2, 17.4k steps. Held out: well-lit people change by 4.8/255 on average; badly lit ones land 9.6/255 from the
teacher. Compared with v2 it leaves well-lit real photos nearly alone and no longer tints hair or blotches bright
clothes, but it lifts hard one-sided sun shadows less.
