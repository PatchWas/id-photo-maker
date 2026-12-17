# Local engine (optional)

The ID Photo Maker web app works fully in the browser with no backend. This folder adds an
**optional** engine you can run on **your own computer** for a better person cut-out:
[HivisionIDPhotos](https://github.com/Zeyi-Lin/HivisionIDPhotos) (Apache-2.0) with
MODNet matting + MTCNN face detection, and an optional BiRefNet "high quality" model.

- It runs on `127.0.0.1` only. The web app refuses any other address, so your photo never
  goes to the internet, even with the engine on.
- It is **off by default**. Turn it on in the editor: Background → Replace color →
  *Local engine (advanced)*.
- Model weights are never committed. You download them with the commands below.

## What it does differently from stock HivisionIDPhotos

`serve.py` runs Hivision's own API (`deploy_api.py`) unchanged, plus:

| Guard | Why |
|---|---|
| CORS allow-list (`ALLOWED_ORIGINS`) instead of `*` | Only the ID Photo Maker site can call it from a browser |
| Port bound to `127.0.0.1` in `docker-compose.yml` | Other devices on your network cannot reach it |
| Only `hivision_modnet`, `modnet_photographic_portrait_matting`, `birefnet-v1-lite`, and `mtcnn` are accepted | RMBG-1.4 is non-commercial; RetinaFace weights have no stated source/license; Face++ would send photos to another company |
| `GRADIO_ANALYTICS_ENABLED=False` | Hivision imports Gradio, which otherwise contacts api.gradio.app on start (no photos, but still a call home) |
| `GET /health` | Lets the app show which models are installed |

## Run with Docker (recommended)

Needs Docker Desktop (or Docker Engine) and about 1 GB of free memory (8 GB more for BiRefNet).

```bash
cd backend
docker compose build

# 1. MODNet weights, with Hivision's own script (never use "--models all": it also fetches RMBG-1.4)
docker compose run --rm engine python scripts/download_model.py --models hivision_modnet modnet_photographic_portrait_matting

# 2. Optional: BiRefNet for the "high quality hair edges" toggle (224 MB, ~8 GB RAM when used)
docker compose run --rm engine python fetch_birefnet.py

# 3. Start it
docker compose up
```

Check it: open http://127.0.0.1:8080/health. You should see `{"ok":true,"models":[...]}`.

## Run without Docker

```bash
git clone https://github.com/Zeyi-Lin/HivisionIDPhotos && cd HivisionIDPhotos
git checkout 5c191e2577f14755a69d9df6db415fab23aca484
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt -r requirements-app.txt uvicorn python-multipart
cp /path/to/id-photo-maker/backend/serve.py /path/to/id-photo-maker/backend/fetch_birefnet.py .
python scripts/download_model.py --models hivision_modnet modnet_photographic_portrait_matting
python fetch_birefnet.py   # optional
python serve.py            # listens on 127.0.0.1:8080
```

## Browser notes

- Chrome and Edge may ask "Allow this site to access devices on your local network?" the first
  time the app contacts the engine. Allow it, or the app cannot reach the engine.
- The app is served over HTTPS and the engine over plain HTTP on 127.0.0.1. Chrome, Edge and
  Firefox allow this for loopback addresses. Safari support was not tested.

## Measured on a 4-core CPU, no GPU (17 Dec 2026, Hivision demo photos)

| Model | Memory | Time per photo |
|---|---|---|
| MODNet + MTCNN | ~0.4 GB | ~0.4 s (API, warm) |
| BiRefNet lite | ~7.6 GB | ~13–17 s |

## What the engine is used for

The web app asks the engine only for the person cut-out (`/human_matting`). Cropping, head
size, background colour, A4 and 4×6 sheets with cut lines stay in the app, because Hivision's
API lays out 6-inch sheets only and the app's crop follows each preset's head-size range.
