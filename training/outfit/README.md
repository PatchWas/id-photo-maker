# AI outfit model (training)

The optional "AI outfit" in the Outfit tab uses a small U-Net trained here. It repaints only the
area below the jaw (navy suit, black suit + tie, white shirt); the face and hair are never changed.
Labelled "Optional (not for official documents)" and off by default in the app.

## Data
Synthetic only: FLUX.2 [klein] 4B (Apache-2.0) makes a "before" portrait of a made-up person and
then edits the clothes into each outfit. No real people's photos are used. DINOv2-small
(Apache-2.0) is used for a feature loss during training only; it is not shipped.

## Train (free Kaggle GPU)
1. Sign up at https://www.kaggle.com and verify a phone number (needed for GPU and internet).
2. Create > New Notebook > File > Import Notebook > `outfit-model.ipynb`.
3. Session options: Accelerator = GPU T4 x2, Internet = On.
4. Save Version > Save & Run All (Commit). It runs up to about 11 hours in the background.
5. Download `outfit.onnx`, `outfit.json`, `results.jpg`, `G.pt`, `train_state.pt` from Output.

`outfit-model-colab.ipynb` is the same pipeline for Google Colab (resumable via Google Drive).
`run_all.py` is the whole pipeline: prompts, FLUX pairs, MediaPipe jaw masks, training, ONNX export.

## Ship a new model
1. Create a GitHub release on this repository (for example tag `outfit-model-v2`) and attach `outfit.onnx`.
   Never commit the weights.
2. In `scripts/fetch-models.mjs` update `OUTFIT.version`, `OUTFIT.url` and `OUTFIT.sha256` of the .onnx
   (`sha256sum outfit.onnx`). A new version folder makes browsers download the new model once.
3. If the training face placement changes, update `CANON` in `src/lib/outfitModel.ts`
   (eye position and eyes-to-chin distance, measured with MediaPipe on the training images).

Model v1 (19 Dec 2026): 1,500 synthetic people at 512×640, channels 48-96-192-384-384,
fp32 ONNX 44 MB (`scripts/prepare_outfit.py` pads Conv inputs to a multiple of 4 channels at build time, working around an ONNX Runtime Web WebGPU bug). About 12 s per outfit on a 4-core CPU in the browser (WebAssembly, one thread),
faster with WebGPU. Known issues: occasional white or skin-coloured blobs near the shoulders or
the bottom edge; long hair over the shoulders can be cut short.
