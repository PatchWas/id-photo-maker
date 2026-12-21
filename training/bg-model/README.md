# Fine-tune the background model on a free Kaggle GPU

The background model is BiRefNet-lite (MIT). This run fine-tunes it on P3M-10k: 9,421 real portraits with hand-made hair mattes (MIT; cite Li et al., ACM MM 2021). No photos from the app or from you go to Kaggle.

## Run
0. Build the notebook: `python make_notebook.py` (writes `bg-model-finetune.ipynb` next to it; don't commit it).
1. Kaggle > Create > New Notebook > File > Import Notebook > upload `bg-model-finetune.ipynb`.
2. Right-hand panel > Session options: Accelerator = GPU T4 x2 (or P100), Internet = On.
3. Save Version (top right) > Save & Run All (Commit) > Save. It runs in the background for about 9 to 10 hours, so you can close the browser.
4. When the version shows "Complete", open it > Output and download `birefnet_ft.onnx`, `results.json`, `results.jpg` and `train_log.txt`. Keep `best.pt` and `train_state.pt` on Kaggle in case we continue.
5. Send those four files back in the thread.

## What it does
1. Downloads P3M-10k from the Hugging Face mirror `nobg/P3M-10K` (about 5.5 GB) and unpacks it.
2. Scores today's model on real test portraits (P3M-500-NP). Each portrait is scored twice, as photographed and pasted on an ID-style wall:
   - hair/edge error,
   - whole-photo error,
   - share of photos with a wrong cut-out.
3. Trains for 8 hours with BiRefNet's own matting losses:
   - half of the samples are pasted on ID-style walls (white, grey, blue, red, sometimes with a door edge),
   - 30% are cropped to head and shoulders.
4. Scores the model every 1,500 steps (about 55 min), keeps the best version, scores it on all 500 test portraits next to today's model, and exports `birefnet_ft.onnx` for the browser. If training never beats today's model, nothing is exported.

## If something fails
- **"CUDA out of memory"**: the script restarts itself with batch size 1.
- **The run hits Kaggle's 12-hour limit**: lower `HOURS` in the last code cell.
- **To continue a run**: add its Output as an input (Add Input > your notebook's output), then set `RESUME=/kaggle/input/<name>/train_state.pt`.

## Ship a new model
1. `pip install onnx onnxconverter-common` and run `python make_fp16.py birefnet_ft.onnx birefnet-ft-fp16.onnx` (the deformable-conv sampling stays in float32).
2. Make a GitHub release of this repo with both files: `birefnet-ft-fp32.onnx` (the downloaded `birefnet_ft.onnx`, renamed) and `birefnet-ft-fp16.onnx`.
3. In `scripts/fetch-models.mjs`, set `RELEASE` to the new tag, both SHA-256 values, and bump `PREP` so browsers fetch the new parts.

The first shipped fine-tune is release `bg-model-ft-1` (run 3, 20 Dec 2026, best at step 12,000). On all 500 test portraits, against BiRefNet-lite as released: on ID-style walls the edge error fell from 43.7 to 35.6 and wrong cut-outs from 1.2% to 0.2%; on the photos as taken the edge error rose from 63.7 to 66.1 and wrong cut-outs from 0.4% to 0.8%. Edges are slightly softer.
