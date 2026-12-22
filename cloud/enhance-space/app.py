"""ID Photo Maker: AI enhance (opt-in).

A small Hugging Face Space (ZeroGPU) that makes a soft portrait clearer with SeedVR2 3B
(ByteDance, Apache-2.0). The app sends a head-and-shoulders JPEG as text, and gets a JPEG
back as text. Pictures stay in memory: nothing is written to disk or logged.

Runs on a computer without a GPU too (about a minute a photo): `python app.py`.
"""
import os

os.environ.setdefault("GRADIO_ANALYTICS_ENABLED", "False")

import spaces  # must come before torch on ZeroGPU

import base64
import io
import subprocess
import sys
import threading
from pathlib import Path

import gradio as gr
import numpy as np
import torch
from huggingface_hub import hf_hub_download
from PIL import Image

CODE_REPO = "https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler"
CODE_COMMIT = "f7362118d67db1045f4374428a0f5c814c7d0b7a"
WEIGHTS_REPO = "numz/SeedVR2_comfyUI"
DIT = "seedvr2_ema_3b_fp16.safetensors"
VAE = "ema_vae_fp16.safetensors"

MAX_BYTES = 1_500_000
MAX_IN_SIDE = 1024
MAX_OUT_SIDE = 1280
SEED = 42

HERE = Path(__file__).resolve().parent
CODE = HERE / "seedvr2"
MODELS = HERE / "models"


def fetch_code() -> None:
    """The SeedVR2 inference code (Apache-2.0), at one fixed version."""
    if (CODE / "src").is_dir():
        return
    CODE.mkdir(exist_ok=True)
    git = ["git", "-C", str(CODE)]
    subprocess.run([*git, "init", "-q"], check=True)
    subprocess.run([*git, "fetch", "-q", "--depth", "1", CODE_REPO, CODE_COMMIT], check=True)
    subprocess.run([*git, "checkout", "-q", "FETCH_HEAD"], check=True)


fetch_code()
for name in (DIT, VAE):
    hf_hub_download(WEIGHTS_REPO, name, local_dir=MODELS)

HAS_GPU = torch.cuda.is_available()
DEVICE = "cuda:0" if HAS_GPU else "cpu"

# The SeedVR2 code tries out the GPU while it is being imported. On ZeroGPU there is no real GPU
# until a request runs, so hide it for the import. (Its answer without a GPU, bfloat16, is also
# the right one for ZeroGPU's cards.)
sys.path.insert(0, str(CODE))
_is_available = torch.cuda.is_available
torch.cuda.is_available = lambda: False
try:
    from src.core.generation_phases import decode_all_batches, encode_all_batches, postprocess_all_batches, upscale_all_batches
    from src.core.generation_utils import compute_generation_info, load_text_embeddings, prepare_runner, setup_generation_context
    from src.core.model_loader import materialize_model
    from src.utils.debug import Debug
finally:
    torch.cuda.is_available = _is_available

debug = Debug(enabled=False)


def context(device: str) -> dict:
    # "Offload" to the same device: the models stay where they are between steps.
    return setup_generation_context(dit_device=device, vae_device=device, dit_offload_device=device, vae_offload_device=device, tensor_offload_device=None, debug=debug)


# Load both models once, at startup. ZeroGPU wants them placed on "cuda" here, not per request.
_ctx = context("cpu")
runner, _cache = prepare_runner(
    dit_model=DIT, vae_model=VAE, model_dir=str(MODELS), debug=debug, ctx=_ctx,
    dit_cache=True, vae_cache=True, dit_id="dit", vae_id="vae",
)
for kind in ("vae", "dit"):
    materialize_model(runner, kind, torch.device("cpu"), runner.config, debug)
if HAS_GPU:
    runner.vae.to("cuda")
    runner.dit.to("cuda")
runner._dit_offload_device = runner._vae_offload_device = torch.device(DEVICE)
_lock = threading.Lock()


@spaces.GPU(duration=30)
def run_model(pixels: np.ndarray, short_side: int) -> np.ndarray:
    """RGB uint8 picture in, clearer RGB uint8 picture out (its short side = `short_side`)."""
    with _lock, torch.inference_mode():
        ctx = context(DEVICE)
        ctx["cache_context"] = _cache
        ctx["text_embeds"] = load_text_embeddings(str(CODE), ctx["dit_device"], ctx["compute_dtype"], debug)
        frames = torch.from_numpy(pixels)[None].float() / 255
        frames, _ = compute_generation_info(ctx=ctx, images=frames, resolution=short_side, max_resolution=0, batch_size=1, seed=SEED, debug=debug)
        ctx = encode_all_batches(runner, ctx=ctx, images=frames, debug=debug, batch_size=1, seed=SEED, resolution=short_side, max_resolution=0, color_correction="lab")
        ctx = upscale_all_batches(runner, ctx=ctx, debug=debug, seed=SEED, cache_model=True)
        ctx = decode_all_batches(runner, ctx=ctx, debug=debug, cache_model=True)
        ctx = postprocess_all_batches(ctx=ctx, debug=debug, color_correction="lab", batch_size=1)
        out = ctx["final_video"][0].float().clamp(0, 1).cpu().numpy()
    return (out * 255).round().astype(np.uint8)


def enhance(image: str, long_side: int) -> str:
    """`image`: a base64 JPEG or PNG. `long_side`: size of the result. Returns a base64 JPEG."""
    try:
        raw = base64.b64decode(image, validate=True) if len(image) < MAX_BYTES * 4 / 3 + 4 else b""
        if not raw:
            raise ValueError("size")
        with Image.open(io.BytesIO(raw), formats=("JPEG", "PNG")) as im:
            if max(im.size) > MAX_IN_SIDE or min(im.size) < 64 or max(im.size) > 4 * min(im.size):
                raise ValueError("dimensions")
            pixels = np.asarray(im.convert("RGB"))
    except Exception:
        raise gr.Error("bad image")
    h, w = pixels.shape[:2]
    long_side = min(MAX_OUT_SIDE, max(256, int(long_side)))
    out = run_model(pixels, round(long_side * min(w, h) / max(w, h)))
    buf = io.BytesIO()
    Image.fromarray(out).save(buf, "JPEG", quality=95, subsampling=0)
    return base64.b64encode(buf.getvalue()).decode()


with gr.Blocks(title="ID Photo Maker: AI enhance") as demo:
    gr.Markdown(
        "# ID Photo Maker: AI enhance\n"
        "This is the service behind the **AI enhance** switch in [ID Photo Maker](https://patchwas.github.io/id-photo-maker/). "
        "It makes a soft portrait clearer with [SeedVR2 3B](https://huggingface.co/ByteDance-Seed/SeedVR2-3B) (Apache-2.0).\n\n"
        "Pictures are handled in memory and are not saved. AI can change fine details, so results are not for official documents."
    )
    gr.api(enhance, api_name="enhance")

demo.queue(max_size=20)

if __name__ == "__main__":
    demo.launch(show_error=True)
