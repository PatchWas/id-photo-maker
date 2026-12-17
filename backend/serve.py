"""Local-only wrapper around the HivisionIDPhotos API (github.com/Zeyi-Lin/HivisionIDPhotos, Apache-2.0).

It runs Hivision's own FastAPI app unchanged, with these guards for ID Photo Maker:
  * CORS only for the ID Photo Maker origins (Hivision's default allows every site).
  * Only the approved models: matting = hivision_modnet, modnet_photographic_portrait_matting,
    birefnet-v1-lite; face detection = mtcnn. RMBG-1.4, RetinaFace and Face++ are refused.
  * Gradio usage analytics are turned off (Hivision imports Gradio, which phones home otherwise).
  * GET /health tells the web app which models are installed.
  * Photos are processed in memory and never written to disk by this wrapper.
"""
import inspect
import os

os.environ["GRADIO_ANALYTICS_ENABLED"] = "False"
os.environ.pop("FACE_PLUS_API_KEY", None)
os.environ.pop("FACE_PLUS_API_SECRET", None)

from fastapi import HTTPException  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402

import deploy_api  # noqa: E402  Hivision's API module (creates `app`)

ALLOWED_MATTING = {"hivision_modnet", "modnet_photographic_portrait_matting", "birefnet-v1-lite"}
ALLOWED_DETECT = {"mtcnn"}
WEIGHTS_DIR = os.path.join(os.path.dirname(deploy_api.__file__), "hivision", "creator", "weights")

_original_choose = deploy_api.choose_handler


def guarded_choose_handler(creator, matting_model_option=None, face_detect_option=None):
    if matting_model_option is not None and matting_model_option not in ALLOWED_MATTING:
        raise HTTPException(status_code=400, detail=f"matting model not allowed: {matting_model_option}")
    if face_detect_option is not None and face_detect_option not in ALLOWED_DETECT:
        raise HTTPException(status_code=400, detail=f"face detector not allowed: {face_detect_option}")
    if matting_model_option and not os.path.exists(os.path.join(WEIGHTS_DIR, f"{matting_model_option}.onnx")):
        raise HTTPException(status_code=409, detail=f"model not installed: {matting_model_option}")
    return _original_choose(creator, matting_model_option, face_detect_option)


deploy_api.choose_handler = guarded_choose_handler

app = deploy_api.app

# Replace Hivision's allow-all CORS with an allow-list.
DEFAULT_ORIGINS = "https://patchwas.github.io,http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173"
origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", DEFAULT_ORIGINS).split(",") if o.strip()]
app.user_middleware = [m for m in app.user_middleware if m.cls is not CORSMiddleware]
app.middleware_stack = None
cors_options = dict(allow_origins=origins, allow_credentials=False, allow_methods=["GET", "POST"], allow_headers=["*"])
# Chrome asks before a public site may call a server on this computer (Private Network Access).
if "allow_private_network" in inspect.signature(CORSMiddleware.__init__).parameters:
    cors_options["allow_private_network"] = True
app.add_middleware(CORSMiddleware, **cors_options)


@app.get("/health")
def health():
    installed = sorted(m for m in ALLOWED_MATTING if os.path.exists(os.path.join(WEIGHTS_DIR, f"{m}.onnx")))
    return {"ok": True, "models": installed}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8080")))
