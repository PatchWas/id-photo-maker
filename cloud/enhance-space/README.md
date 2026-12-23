---
title: ID Photo Enhance
emoji: 📷
colorFrom: blue
colorTo: indigo
sdk: gradio
sdk_version: 6.34.0
python_version: "3.12.12"
app_file: app.py
pinned: false
license: apache-2.0
---

# AI enhance Space (opt-in)

The service behind the **AI enhance (cloud)** switch in the Retouch tab of
[ID Photo Maker](https://patchwas.github.io/id-photo-maker/). The app sends a head-and-shoulders
JPEG; the Space makes it clearer with **SeedVR2 3B** (ByteDance, Apache-2.0) and sends it back.
Pictures are handled in memory: `app.py` does not write them to disk or log them. AI guesses
fine detail, so results are not for official documents.

- The switch shows only on a site built with `VITE_CLOUD_ENHANCE_URL`. It is off by default, asks
  before the first upload, and is not offered for sizes that refuse edited photos.
- The browser calls the Space directly, so each visitor uses their own free GPU time: 2 minutes a
  day without a Hugging Face sign-in (read 22 Dec 2026, https://huggingface.co/docs/hub/spaces-zerogpu).
- If the Space is asleep, busy, or out of quota, the app says so and the on-device sharpening
  still works.

## Set up (one time)

You need a free Hugging Face account with a verified email that is more than 30 days old.

1. Open https://huggingface.co/new-space. Name it `id-photo-enhance`, pick **Gradio** (Blank
   template), choose **ZeroGPU** as the hardware and **Public**, then **Create Space**.
2. In the Space open **Files → + Contribute → Upload files**, add `app.py`, `requirements.txt` and
   this `README.md`, and commit. The first start downloads about 7 GB, so give it time. It is ready
   when the badge says **Running**.
3. On GitHub open **Settings → Secrets and variables → Actions → Variables → New repository
   variable**: name `VITE_CLOUD_ENHANCE_URL`, value `https://<your-hf-name>-id-photo-enhance.hf.space`.
4. Re-run the latest **Deploy to GitHub Pages** workflow.

To turn it off, delete the variable and deploy again.

## Test without a GPU

`pip install -r requirements.txt gradio==6.34.0 spaces`, then `python app.py` (about 16 GB of memory,
1 to 2 minutes a photo), and start the app with `VITE_CLOUD_ENHANCE_URL=http://127.0.0.1:7860 npm run dev`.
