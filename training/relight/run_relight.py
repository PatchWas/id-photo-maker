# ID Photo Maker: train a small in-browser "studio light" model on synthetic data (v3).
# v3 vs v2: adds well-lit people whose target is the photo itself (so good photos are left alone), more badly lit
# people, losses that keep colour changes smooth and grey (no tinted hair, no blotches on bright clothes), and a
# warm start from the v2 weights when the earlier run is added as input.
# Stages: prompts -> FLUX.2 klein 4B makes badly lit synthetic portraits -> Qwen-Image-Edit-2511 + Studio-DeLight
# relights them (teacher) -> quality check -> train a tiny gain/bias model -> ONNX export + results grid.
# Every stage resumes from what is already in --out and has a time budget (Kaggle: 12 h per run).
# Only synthetic people are used; no real photos.
#
# Licenses (checked 18 Dec 2026, from the Hugging Face model cards): FLUX.2 klein 4B = Apache-2.0,
# Qwen-Image-Edit-2511 = Apache-2.0 (unsloth GGUF build = Apache-2.0, 3-bit Q3_K_M tested on CPU 18 Dec), QIE-2511-Studio-DeLight LoRA = Apache-2.0,
# Qwen-Image-Edit-2511-Lightning LoRA = Apache-2.0, MediaPipe Face Landmarker = Apache-2.0.
# The exported model is our own and only predicts smooth brightness/colour maps, so it cannot change facial features.
import argparse, glob, json, math, os, random, time, urllib.request

ap = argparse.ArgumentParser()
ap.add_argument("--out", default="/kaggle/working")
ap.add_argument("--persons", type=int, default=600)
ap.add_argument("--size", default="512x640", help="WxH of generated photos")
ap.add_argument("--gen-hours", type=float, default=7.0, help="budget for inputs + teacher (from start of run)")
ap.add_argument("--train-hours", type=float, default=2.0)
ap.add_argument("--train-steps", type=int, default=40000)
ap.add_argument("--holdout", type=int, default=16, help="held-out people per group (badly lit / well lit)")
ap.add_argument("--good", type=int, default=500, help="well-lit people whose target is the photo itself")
ap.add_argument("--init", default="auto", help="auto = start from relight_G.pt of an earlier run in /kaggle/input; none; or a path")
ap.add_argument("--gguf", default="qwen-image-edit-2511-Q3_K_M.gguf", help="Q3_K_M (~10 GB) fits a T4 with room; Q4_0 is ~12 GB")
ap.add_argument("--teacher-dtype", default="auto", help="auto | fp16 | bf16 | fp32 compute dtype for the teacher")
ap.add_argument("--device", default="auto", help="auto | cpu (cpu only for a smoke test)")
ap.add_argument("--free-disk", type=int, default=-1, help="delete each big model from the download cache once its stage is done (default: on with a GPU)")
ap.add_argument("--stages", default="prompts,encode,inputs,teacher,check,train,export,grid")
args = ap.parse_args()
T0 = time.time()
W, H = (int(v) for v in args.size.split("x"))
OUT = args.out; os.makedirs(OUT, exist_ok=True)
D = f"{OUT}/pairs"; EMB = "/tmp/relight-emb" if OUT.startswith("/kaggle") else f"{OUT}/emb";  # Kaggle: keep big embeddings off the 20 GB output disk
os.makedirs(D, exist_ok=True); os.makedirs(EMB, exist_ok=True)
STAGES = set(args.stages.split(","))
import sys, traceback, shutil
os.environ.setdefault('PYTORCH_CUDA_ALLOC_CONF', 'expandable_segments:True')
class Tee:
    def __init__(s, *f): s.f = f
    def write(s, x):
        for f in s.f: f.write(x); f.flush()
    def flush(s):
        for f in s.f: f.flush()
_logf = open(f"{OUT}/run.log", "a"); sys.stdout = Tee(sys.__stdout__, _logf); sys.stderr = Tee(sys.__stderr__, _logf)
# reuse photos from an earlier run added as notebook input (Add Input > your earlier notebook version)
_old = [p for p in glob.glob("/kaggle/input/**/pairs/*.png", recursive=True) if p.endswith(("_a.png", "_t.png"))]
for p in _old:
    q = f"{D}/{os.path.basename(p)}"
    if not os.path.exists(q): shutil.copy(p, q)
for name in ("prompts.json", "prompts_good.json"):
    for p in glob.glob(f"/kaggle/input/**/{name}", recursive=True)[:1]:
        if not os.path.exists(f"{OUT}/{name}"): shutil.copy(p, f"{OUT}/{name}")
if _old: print(f"reused {len(_old)} photos from an earlier run", flush=True)
import torch
NG = torch.cuda.device_count() if args.device == "auto" else 0
DEV = "cuda:0" if NG else "cpu"
DEV2 = "cuda:1" if NG > 1 else DEV
print(f"GPUs: {NG} {[torch.cuda.get_device_name(i) for i in range(NG)]}", flush=True)
def drop_cache(repo):
    """Kaggle has limited disk: FLUX (16 GB) and the Qwen parts (27 GB) don't need to sit there together."""
    if not (args.free_disk == 1 or (args.free_disk == -1 and NG)) or os.path.isdir(repo): return
    import shutil
    from huggingface_hub.constants import HF_HUB_CACHE
    p = os.path.join(HF_HUB_CACHE, "models--" + repo.replace("/", "--"))
    if os.path.isdir(p): shutil.rmtree(p, ignore_errors=True); print(f"freed disk: {repo}", flush=True)
def log(*a): print(f"[{(time.time()-T0)/60:6.1f} min]", *a, flush=True)
def free():
    import gc; gc.collect()
    if NG: torch.cuda.empty_cache()

FLUX = os.environ.get("FLUX_PATH", "black-forest-labs/FLUX.2-klein-4B")
QWEN = os.environ.get("QWEN_PATH", "Qwen/Qwen-Image-Edit-2511")
TEACHER_PROMPT = "Neutral uniform lighting Preserve identity and composition"

# ---------------------------------------------------------------- prompts (badly lit, everyday photos)
LIGHTS = [
    "harsh direct sunlight from the left side casting a strong shadow across half the face",
    "harsh direct sunlight from the right side casting a strong shadow across half the face",
    "single window light from the left, the right side of the face in deep shadow",
    "single window light from the right, the left side of the face in deep shadow",
    "overhead fluorescent ceiling light, dark eye sockets, shadows under the nose and chin",
    "warm orange tungsten room lighting, slightly underexposed",
    "on-camera phone flash, shiny hot spots on the forehead and nose, dark falloff",
    "dim room lighting, underexposed, slightly grainy",
    "mixed lighting, cool daylight from one side and warm lamp light from the other",
    "light from a low desk lamp below the face",
    "greenish office fluorescent lighting, uneven",
    "backlit by a bright window, face slightly darker than the background",
    "strong top light from a spotlight, bright forehead and dark lower face",
    "late afternoon golden sunlight from the side, warm colour cast",
]
def make_prompts(n, seed=7):
    r = random.Random(seed)
    ages = ["18-year-old", "22-year-old", "27-year-old", "33-year-old", "40-year-old", "48-year-old", "57-year-old", "66-year-old"]
    eth = ["Thai", "Thai", "Southeast Asian", "East Asian", "South Asian", "Black", "White", "Hispanic", "Middle Eastern", "Filipino", "Vietnamese", "Indonesian"]
    hair_m = ["short black hair", "buzz cut", "short wavy hair", "side-parted hair", "short grey hair", "curly short hair", "bald head", "medium-length hair"]
    hair_w = ["hair tied back", "shoulder-length straight hair", "short bob", "long straight hair", "hair in a bun", "curly hair tied back",
              "short pixie cut", "a plain dark headscarf covering the hair", "hair in a low ponytail"]
    clothes = ["a grey t-shirt", "a white t-shirt", "a black t-shirt", "a navy polo shirt", "a red hoodie", "a beige sweater", "a denim shirt",
               "a light blue collared shirt", "a white blouse", "a dark suit jacket and white shirt", "a school uniform white shirt", "a green sweater"]
    bgs = ["plain white wall", "plain light grey wall", "plain light blue wall", "plain off-white wall", "plain cream wall"]
    out = []
    for i in range(n):
        g = r.choice(["man", "woman"]); h = r.choice(hair_m if g == "man" else hair_w)
        ex = r.choice(["", "", "", "wearing glasses, "] + (["with a light beard, "] if g == "man" else []))
        li = LIGHTS[i % len(LIGHTS)]
        out.append(f"Photo of a {r.choice(ages)} {r.choice(eth)} {g} facing the camera, neutral expression, mouth closed, {h}, {ex}"
                   f"wearing {r.choice(clothes)}, standing in front of a {r.choice(bgs)}, {li}, head and shoulders, "
                   f"amateur snapshot, realistic skin texture, photorealistic")
    return out

GOOD_LIGHTS = [
    "soft even front lighting from a large softbox, correctly exposed, natural colours, no harsh shadows",
    "bright even daylight from a big window behind the camera, correctly exposed, natural skin tones",
    "professional photo studio lighting, soft key light and fill light, even exposure, neutral white balance",
    "even overcast daylight, soft shadows, correctly exposed, true colours",
    "well lit indoor photo with soft diffused light, neutral colours, good exposure",
]
def make_good_prompts(n, seed=11):
    """Same kinds of people, but already in good light: the model must leave these alone."""
    base = make_prompts(n, seed)
    out = [p.replace(LIGHTS[i % len(LIGHTS)], GOOD_LIGHTS[i % len(GOOD_LIGHTS)]) for i, p in enumerate(base)]
    assert all(g in p for g, p in zip((GOOD_LIGHTS[i % len(GOOD_LIGHTS)] for i in range(n)), out))
    return out

if "prompts" in STAGES:
    old = json.load(open(f"{OUT}/prompts.json")) if os.path.exists(f"{OUT}/prompts.json") else []
    if len(old) < args.persons:   # keep an earlier run's prompts (and photos); add new people after them
        json.dump(old + make_prompts(args.persons)[len(old):], open(f"{OUT}/prompts.json", "w"), indent=0)
    old = json.load(open(f"{OUT}/prompts_good.json")) if os.path.exists(f"{OUT}/prompts_good.json") else []
    if len(old) < args.good:
        json.dump(old + make_good_prompts(args.good)[len(old):], open(f"{OUT}/prompts_good.json", "w"), indent=0)
prompts = json.load(open(f"{OUT}/prompts.json"))[: args.persons]
prompts_good = json.load(open(f"{OUT}/prompts_good.json"))[: args.good] if os.path.exists(f"{OUT}/prompts_good.json") else []
# (key, prompt, seed): badly lit people are 00000.., well-lit people g00000..
ITEMS = [(f"{i:05d}", p, i) for i, p in enumerate(prompts)] + [(f"g{i:05d}", p, 100000 + i) for i, p in enumerate(prompts_good)]
deadline_gen = T0 + args.gen_hours * 3600

# ---------------------------------------------------------------- FLUX: text embeddings, then badly lit inputs
if "encode" in STAGES:
    todo = [(k, p) for k, p, _ in ITEMS if not os.path.exists(f"{EMB}/{k}.pt") and not os.path.exists(f"{D}/{k}_a.png")]
    if todo:
        from diffusers import Flux2KleinPipeline
        pipe = Flux2KleinPipeline.from_pretrained(FLUX, transformer=None, vae=None, torch_dtype=torch.bfloat16).to(DEV2)
        for k, p in todo:
            with torch.no_grad(): e = pipe.encode_prompt(p, device=DEV2)
            torch.save((e[0] if isinstance(e, tuple) else e).to("cpu", torch.bfloat16).clone(), f"{EMB}/{k}.pt")
        log(f"encode: {len(todo)} prompts"); del pipe; free()

def finite_ok(img):
    import numpy as np
    a = np.asarray(img, dtype=np.float32); return np.isfinite(a).all() and a.std() > 8

if "inputs" in STAGES:
    todo = [(k, i) for k, _, i in ITEMS if not os.path.exists(f"{D}/{k}_a.png") and not os.path.exists(f"{D}/{k}_skip")]
    if todo:
        from diffusers import Flux2KleinPipeline
        dtype = torch.bfloat16 if (not NG or torch.cuda.is_bf16_supported(including_emulation=False)) else torch.float16
        pipe = Flux2KleinPipeline.from_pretrained(FLUX, text_encoder=None, tokenizer=None, torch_dtype=dtype).to(DEV)
        t = time.time()
        for n, (k, i) in enumerate(todo):
            if time.time() > deadline_gen: log("inputs: time budget reached"); break
            emb = torch.load(f"{EMB}/{k}.pt")
            img = pipe(prompt_embeds=emb.to(DEV, dtype), width=W, height=H, num_inference_steps=4, guidance_scale=1.0,
                       generator=torch.Generator(DEV).manual_seed(i)).images[0]
            if not finite_ok(img) and dtype == torch.float16:
                log("inputs: fp16 looked broken, switching to bfloat16"); dtype = torch.bfloat16; pipe.to(dtype=dtype)
                img = pipe(prompt_embeds=emb.to(DEV, dtype), width=W, height=H, num_inference_steps=4, guidance_scale=1.0,
                           generator=torch.Generator(DEV).manual_seed(i)).images[0]
            if not finite_ok(img): open(f"{D}/{k}_skip", "w").write("bad input"); continue
            img.save(f"{D}/{k}_a.png")
            if k.startswith("g"): img.save(f"{D}/{k}_t.png")   # well lit: the target is the photo itself (no teacher)
            os.remove(f"{EMB}/{k}.pt")
            if n % 25 == 0: log(f"inputs: {n+1}/{len(todo)}, {(time.time()-t)/(n+1):.1f}s each")
        del pipe; free()
    if all(os.path.exists(f"{D}/{k}_a.png") or os.path.exists(f"{D}/{k}_skip") for k, _, _ in ITEMS) or time.time() > deadline_gen:
        drop_cache(FLUX)

# ---------------------------------------------------------------- teacher: Qwen-Image-Edit-2511 + Studio-DeLight
# ---- float16 safety for GPUs without bfloat16 (T4). Tested on CPU 18 Dec: output matches the bf16 run.
def patch_gguf_fp16_safe():
    """Qwen-Image has huge activations that overflow float16 (max 65504) on GPUs without bfloat16 (Kaggle T4).
    Every GGUF linear runs its matmul in fp16 on a scaled-down input (x / s), then rescales in fp32 and returns fp32,
    so everything between matmuls (residuals, gates, norms) stays fp32. If a matmul still overflows, retry with a larger s."""
    from diffusers.quantizers.gguf.utils import GGUFLinear
    if getattr(GGUFLinear, "_fp16_safe", False): return
    orig = GGUFLinear.forward
    def fwd(self, inputs, *a, **k):
        cd = getattr(self, "compute_dtype", None)
        if cd != torch.float16: return orig(self, inputs, *a, **k)
        x = inputs.float()
        m = x.abs().amax().item() if x.numel() else 0.0
        s = 1.0
        while m / s > 256: s *= 16
        bias = self.bias
        for _ in range(6):
            y = orig(self, (x / s).to(cd), *a, **k).float()
            if torch.isfinite(y).all(): break
            s *= 64
        if bias is not None:
            bf = bias.float(); y = (y - bf) * s + bf
        else:
            y = y * s
        return y
    GGUFLinear.forward = fwd; GGUFLinear._fp16_safe = True

def patch_sdpa_mixed():
    """q and k leave their fp16 RMSNorm while v stays fp32: run attention in fp32 when dtypes differ."""
    import torch.nn.functional as F
    if getattr(F.scaled_dot_product_attention, "_mixed", False): return
    orig = F.scaled_dot_product_attention
    def sdpa(*a, **kw):
        names = ["query", "key", "value"]
        t = list(a[:3]) + [kw.get(n) for n in names[len(a[:3]):]]
        if all(torch.is_tensor(x) for x in t) and not (t[0].dtype == t[1].dtype == t[2].dtype):
            t = [x.float() for x in t]
            m = kw.get("attn_mask")
            if m is not None and m.is_floating_point(): kw["attn_mask"] = m.float()
            for n in names: kw.pop(n, None)
            return orig(*t, *a[3:], **kw)
        return orig(*a, **kw)
    sdpa._mixed = True; F.scaled_dot_product_attention = sdpa

def lora_to_fp32(module):
    """LoRA weights are small (~1 GB for both LoRAs in fp32); fp32 keeps their path from overflowing too."""
    n = 0
    for name, p in module.named_parameters():
        if "lora_" in name and p.dtype == torch.float16: p.data = p.data.float(); n += 1
    return n

def lightning_scheduler():
    from diffusers import FlowMatchEulerDiscreteScheduler
    return FlowMatchEulerDiscreteScheduler.from_config({
        "base_image_seq_len": 256, "base_shift": math.log(3), "invert_sigmas": False, "max_image_seq_len": 8192, "max_shift": math.log(3),
        "num_train_timesteps": 1000, "shift": 1.0, "shift_terminal": None, "stochastic_sampling": False, "time_shift_type": "exponential",
        "use_beta_sigmas": False, "use_dynamic_shifting": True, "use_exponential_sigmas": False, "use_karras_sigmas": False})

def qwen_base():
    if os.path.isdir(QWEN): return QWEN
    from huggingface_hub import snapshot_download
    return snapshot_download(QWEN, allow_patterns=["text_encoder/*", "tokenizer/*", "processor/*", "vae/*", "scheduler/*", "model_index.json", "transformer/config.json"])

def qmod_sized():
    import diffusers.pipelines.qwenimage.pipeline_qwenimage_edit_plus as qmod
    qmod.VAE_IMAGE_SIZE = W * H   # encode the reference at output size instead of 1 MP: ~2x faster, same framing
    return qmod

def teacher_encode(todo):
    """Phase A: the 7B vision-language text encoder reads each photo + the instruction. Saves embeddings."""
    from diffusers import QwenImageEditPlusPipeline
    from PIL import Image
    qmod = qmod_sized(); base = qwen_base(); te_kw = {}; dev = "cpu"; dt = torch.bfloat16
    if NG and os.environ.get("TE_ON_CPU") != "1":
        # 7B in fp16 does not fit a 16 GB T4: 4-bit on the second GPU
        from transformers import BitsAndBytesConfig, Qwen2_5_VLForConditionalGeneration
        dev, dt = DEV2, torch.float16
        te_kw["text_encoder"] = Qwen2_5_VLForConditionalGeneration.from_pretrained(f"{base}/text_encoder", device_map={"": DEV2},
            quantization_config=BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.float16), dtype=torch.float16)
    pipe = QwenImageEditPlusPipeline.from_pretrained(base, transformer=None, vae=None, torch_dtype=dt, **te_kw)
    if not te_kw: pipe.text_encoder.to(dev)
    t = time.time()
    for n, k in enumerate(todo):
        img = Image.open(f"{D}/{k}_a.png").convert("RGB")
        cw, ch = qmod.calculate_dimensions(qmod.CONDITION_IMAGE_SIZE, img.width / img.height)
        with torch.no_grad():
            e, m = pipe.encode_prompt(prompt=TEACHER_PROMPT, image=[pipe.image_processor.resize(img, ch, cw)], device=dev)
        if not torch.isfinite(e).all():
            if dev == "cpu": raise SystemExit("text encoder output is broken even on CPU")
            log("teacher-encode: 4-bit GPU text encoder gave NaN, redoing on CPU in bfloat16")
            del pipe; free(); os.environ["TE_ON_CPU"] = "1"; return teacher_encode(todo)
        torch.save((e.cpu(), None if m is None else m.cpu()), f"{EMB}/t{k}.pt")
        if n % 25 == 0: log(f"teacher-encode: {n+1}/{len(todo)}, {(time.time()-t)/(n+1):.1f}s each on {dev}")
    del pipe; free()

def lightning_scheduler():
    from diffusers import FlowMatchEulerDiscreteScheduler
    return FlowMatchEulerDiscreteScheduler.from_config({
        "base_image_seq_len": 256, "base_shift": math.log(3), "invert_sigmas": False, "max_image_seq_len": 8192, "max_shift": math.log(3),
        "num_train_timesteps": 1000, "shift": 1.0, "shift_terminal": None, "stochastic_sampling": False, "time_shift_type": "exponential",
        "use_beta_sigmas": False, "use_dynamic_shifting": True, "use_exponential_sigmas": False, "use_karras_sigmas": False})

def load_teacher(cdtype, gguf_name):
    """Phase B: the 20B image model (GGUF 3-bit, ~10 GB) with the Lightning 4-step and Studio-DeLight LoRAs."""
    from diffusers import QwenImageEditPlusPipeline, QwenImageTransformer2DModel, GGUFQuantizationConfig
    from huggingface_hub import hf_hub_download
    qmod_sized(); base = qwen_base()
    if cdtype == torch.float16: patch_gguf_fp16_safe(); patch_sdpa_mixed()
    gguf = os.environ.get("GGUF_PATH") or hf_hub_download(os.environ.get("GGUF_REPO", "unsloth/Qwen-Image-Edit-2511-GGUF"), gguf_name)
    tr = QwenImageTransformer2DModel.from_single_file(gguf, config=f"{base}/transformer",
            quantization_config=GGUFQuantizationConfig(compute_dtype=cdtype), torch_dtype=cdtype)
    pipe = QwenImageEditPlusPipeline.from_pretrained(base, transformer=tr, text_encoder=None, tokenizer=None, processor=None,
                                                     scheduler=lightning_scheduler(), torch_dtype=cdtype)
    lt = os.environ.get("LIGHTNING_PATH") or hf_hub_download("lightx2v/Qwen-Image-Edit-2511-Lightning", "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors")
    dl = os.environ.get("DELIGHT_PATH") or hf_hub_download("mario-d-robot/QIE-2511-Studio-DeLight", "QIE-2511-Studio-DeLight-5000.safetensors")
    pipe.load_lora_weights(os.path.dirname(lt), weight_name=os.path.basename(lt), adapter_name="lightning")
    pipe.load_lora_weights(os.path.dirname(dl), weight_name=os.path.basename(dl), adapter_name="delight")
    pipe.set_adapters(["lightning", "delight"], adapter_weights=[1.0, 1.0])
    if cdtype == torch.float16: log(f"teacher: fp16-safe mode, {lora_to_fp32(pipe.transformer)} LoRA tensors in fp32")
    return pipe.to(DEV)

def teacher_one(pipe, k, seed):
    from PIL import Image
    e, m = torch.load(f"{EMB}/t{k}.pt")
    return pipe(image=[Image.open(f"{D}/{k}_a.png").convert("RGB")], prompt_embeds=e.to(DEV, pipe.transformer.dtype),
                prompt_embeds_mask=None if m is None else m.to(DEV), width=W, height=H, num_inference_steps=4, true_cfg_scale=1.0,
                generator=torch.Generator("cpu").manual_seed(seed)).images[0]

if "teacher" in STAGES:
    todo = sorted(k for k in (os.path.basename(f)[:-6] for f in glob.glob(f"{D}/*_a.png"))
                  if not os.path.exists(f"{D}/{k}_t.png") and not os.path.exists(f"{D}/{k}_skip"))
    if todo:
        enc = [k for k in todo if not os.path.exists(f"{EMB}/t{k}.pt")]
        if enc: teacher_encode(enc)
        cands = {"fp16": [torch.float16], "bf16": [torch.bfloat16], "fp32": [torch.float32]}.get(args.teacher_dtype)
        if cands is None:
            cands = [torch.bfloat16] if not NG or torch.cuda.is_bf16_supported(including_emulation=False) else [torch.float16, torch.bfloat16]
        # smaller GGUF builds only if the GPU runs out of memory
        ggufs = [args.gguf] + [g for g in ("qwen-image-edit-2511-Q3_K_S.gguf", "qwen-image-edit-2511-Q2_K.gguf") if g != args.gguf]
        tries = [(cd, g) for cd in cands for g in ggufs]
        pipe = out = None
        for cd, g in tries:
            try:
                if pipe is None: pipe = load_teacher(cd, g)
                t = time.time(); out = teacher_one(pipe, todo[0], int(todo[0]))
                log(f"teacher: compute {cd}, {g}, first image {time.time()-t:.0f}s")
                if NG: log(f"GPU memory peak: {round(torch.cuda.max_memory_allocated(0)/1e9, 1)} GB")
                if finite_ok(out): break
                log(f"teacher: {cd} output looked broken (NaN or blank)"); out.save(f"{OUT}/teacher_broken_{str(cd)[6:]}.png")
            except Exception as ex:
                log(f"teacher: {cd} {g} failed: {type(ex).__name__}: {str(ex)[:300]}"); traceback.print_exc()
                if NG: log(f"GPU memory: {[round(torch.cuda.max_memory_allocated(i)/1e9, 1) for i in range(NG)]} GB peak")
            out = None; pipe = None; free()
            if NG:
                for i in range(NG): torch.cuda.reset_peak_memory_stats(i)
        if out is None: raise SystemExit("teacher failed in every setting; send run.log back")
        out.save(f"{D}/{todo[0]}_t.png"); t = time.time()
        for n, k in enumerate(todo[1:], 1):
            if time.time() > deadline_gen: log("teacher: time budget reached"); break
            try: out = teacher_one(pipe, k, int(k))
            except Exception as ex:
                log(f"teacher: {k} failed: {type(ex).__name__}: {str(ex)[:200]}"); free(); continue
            if finite_ok(out): out.save(f"{D}/{k}_t.png")
            else: open(f"{D}/{k}_skip", "w").write("teacher broken")
            if n % 10 == 0: log(f"teacher: {n+1}/{len(todo)}, {(time.time()-t)/n:.1f}s each")
        del pipe; free()
    drop_cache(QWEN); drop_cache(os.environ.get("GGUF_REPO", "unsloth/Qwen-Image-Edit-2511-GGUF"))

# ---------------------------------------------------------------- check: same face, same place, light actually changed
def get_landmarker():
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    task = f"{OUT}/face_landmarker.task"
    if not os.path.exists(task):
        urllib.request.urlretrieve("https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task", task)
    return mp, vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=task), num_faces=1))

if "check" in STAGES:
    import numpy as np, cv2
    mp, lm = get_landmarker(); stats = {"ok": 0, "skip": 0}
    def pts(rgb):
        r = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
        return None if not r.face_landmarks else np.array([[p.x * rgb.shape[1], p.y * rgb.shape[0]] for p in r.face_landmarks[0]])
    for f in sorted(glob.glob(f"{D}/*_t.png")):
        k = os.path.basename(f)[:-6]
        if os.path.exists(f"{D}/{k}_ok") or os.path.exists(f"{D}/{k}_skip"): continue
        a = cv2.cvtColor(cv2.imread(f"{D}/{k}_a.png"), cv2.COLOR_BGR2RGB); t = cv2.cvtColor(cv2.imread(f), cv2.COLOR_BGR2RGB)
        pa, pt = pts(a), pts(t)
        why = None
        if pa is None or pt is None: why = "no face"
        elif k.startswith("g"): pass   # well lit, target = itself
        else:
            iod = np.linalg.norm(pa[33] - pa[263]); shift = np.linalg.norm(pa - pt, axis=1).mean() / iod
            if shift > 0.06: why = f"face moved {shift:.3f}"
        if why is None and not k.startswith("g") and np.abs(cv2.blur(a, (31, 31)).astype(np.float32) - cv2.blur(t, (31, 31))).mean() < 4: why = "light barely changed"
        if why: open(f"{D}/{k}_skip", "w").write(why); stats["skip"] += 1
        else: open(f"{D}/{k}_ok", "w").write("1"); stats["ok"] += 1
    log("check:", stats)

# ---------------------------------------------------------------- model: tiny U-Net -> smooth gain/bias maps
import torch.nn as nn, torch.nn.functional as F
NW, NH = 256, 320   # the network sees the photo at this size; its maps are applied at full size in the browser
def blk(i, o): return nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.GroupNorm(8, o), nn.SiLU(), nn.Conv2d(o, o, 3, padding=1), nn.GroupNorm(8, o), nn.SiLU())
class Relight(nn.Module):
    """photo (-1..1, NW x NH) -> gain (3) + bias (3) at 1/4 size. out = photo * gain + bias. Low-res maps keep every facial detail."""
    def __init__(s, c=(32, 64, 128, 256)):
        super().__init__()
        s.inc = blk(3, c[0]); s.down = nn.ModuleList([blk(c[i], c[i + 1]) for i in range(len(c) - 1)])
        s.up = nn.ModuleList([blk(c[i + 1] + c[i], c[i]) for i in reversed(range(2, len(c) - 1))])
        s.head = nn.Conv2d(c[2], 6, 3, padding=1); nn.init.zeros_(s.head.weight); nn.init.zeros_(s.head.bias)
    def forward(s, x):
        h = [s.inc(x)]
        for dn in s.down: h.append(dn(F.avg_pool2d(h[-1], 2)))
        y = h.pop()
        for up in s.up:
            sk = h.pop(); y = up(torch.cat([F.interpolate(y, size=sk.shape[-2:], mode="bilinear", align_corners=False), sk], 1))
        g = s.head(y)                                      # 1/4 resolution
        return torch.cat([torch.exp(g[:, :3].clamp(-2, 2)), torch.tanh(g[:, 3:]) * 0.5], 1)
def apply_maps(x, maps):
    mp_ = F.interpolate(maps, size=x.shape[-2:], mode="bilinear", align_corners=False)
    return ((x + 1) / 2 * mp_[:, :3] + mp_[:, 3:]) * 2 - 1

def keys_ok():
    ks = sorted(os.path.basename(f)[:-3] for f in glob.glob(f"{D}/*_ok"))
    tr, te = [], []
    for grp in ([k for k in ks if not k.startswith("g")], [k for k in ks if k.startswith("g")]):
        n = min(args.holdout, len(grp) // 4)
        tr += grp[: len(grp) - n]; te += grp[len(grp) - n:]
    return tr, te

def blur(z, s):
    k = int(s * 3) * 2 + 1; xs = torch.arange(k, device=z.device) - k // 2; g = torch.exp(-xs.float() ** 2 / (2 * s * s)); g = g / g.sum()
    z = F.conv2d(F.pad(z, (k // 2, k // 2, 0, 0), mode="replicate"), g.view(1, 1, 1, k).repeat(z.shape[1], 1, 1, 1), groups=z.shape[1])
    return F.conv2d(F.pad(z, (0, 0, k // 2, k // 2), mode="replicate"), g.view(1, 1, k, 1).repeat(z.shape[1], 1, 1, 1), groups=z.shape[1])

def synth_shading(t, r):
    """Extra pairs from a teacher (clean) image: random smooth directional shading + colour cast."""
    _, h, w = t.shape
    ang = r.uniform(0, 2 * math.pi); yy, xx = torch.meshgrid(torch.linspace(-1, 1, h), torch.linspace(-1, 1, w), indexing="ij")
    d = (xx * math.cos(ang) + yy * math.sin(ang)) * r.uniform(2, 9)
    shade = r.uniform(0.35, 0.8) + (1 - r.uniform(0.35, 0.8) + r.uniform(0, 0.4)) * torch.sigmoid(d)
    cast = torch.tensor([r.uniform(0.8, 1.15), r.uniform(0.85, 1.1), r.uniform(0.7, 1.15)]).view(3, 1, 1)
    return (((t + 1) / 2) * shade * cast * r.uniform(0.7, 1.2)).clamp(0, 1) * 2 - 1

if "train" in STAGES:
    import numpy as np
    from PIL import Image
    tr_keys, te_keys = keys_ok(); json.dump(te_keys, open(f"{OUT}/test_keys.json", "w"))
    log(f"train: {len(tr_keys)} pairs, {len(te_keys)} held out")
    if not tr_keys: raise SystemExit("no usable pairs")
    def load(p): return torch.from_numpy(np.asarray(Image.open(p).convert("RGB").resize((W, H)), np.float32) / 127.5 - 1).permute(2, 0, 1)
    def pair(k):
        if k.startswith("g"): x = load(f"{D}/{k}_a.png"); return x, x   # well lit: input and target are the same picture
        return load(f"{D}/{k}_a.png"), load(f"{D}/{k}_t.png")
    data = [pair(k) for k in tr_keys]
    G = Relight().to(DEV); opt = torch.optim.AdamW(G.parameters(), 3e-4, weight_decay=1e-4)
    log(f"model params {sum(p.numel() for p in G.parameters())/1e6:.2f}M")
    ck = f"{OUT}/relight_state.pt"; it0 = 0
    if os.path.exists(ck): st = torch.load(ck, map_location=DEV); G.load_state_dict(st["G"]); opt.load_state_dict(st["opt"]); it0 = st["it"]; log("resumed at", it0)
    else:
        init = args.init
        if init == "auto": init = next(iter(sorted(glob.glob("/kaggle/input/**/relight_G.pt", recursive=True))), "none")
        if init != "none" and os.path.exists(init): G.load_state_dict(torch.load(init, map_location=DEV)); log("warm start from", init)
    n_good = sum(k.startswith("g") for k in tr_keys); log(f"train: {n_good} well-lit pairs (target = itself)")
    r = random.Random(0); B = 16 if NG else 4
    def batch():
        xs, ts = [], []
        for _ in range(B):
            a, t = r.choice(data); u = r.random()
            if u < 0.25: a = synth_shading(t, r)          # synthetic shading on the clean image
            elif u < 0.30: a = t                           # already good light -> leave it alone
            if a is t and r.random() < 0.7:
                # real phones differ a little in colour and contrast: a well-lit photo stays as it is
                m = torch.tensor([r.uniform(0.93, 1.07) for _ in range(3)]).view(3, 1, 1); c = r.uniform(0.9, 1.1)
                a = t = ((((t + 1) / 2 - 0.5) * c + 0.5) * m).clamp(0, 1) * 2 - 1
            if r.random() < 0.5:   # phone noise and softness on the input only
                a = (blur(a[None], r.uniform(0.3, 1.0))[0] + torch.randn_like(a) * r.uniform(0, 0.03)).clamp(-1, 1)
            if r.random() < 0.5: a, t = a.flip(-1), t.flip(-1)
            g = 1 + 0.2 * (r.random() - 0.5); a = (((a + 1) * g) - 1).clamp(-1, 1)   # exposure jitter on input only
            xs.append(a); ts.append(t)
        return torch.stack(xs).to(DEV), torch.stack(ts).to(DEV)
    deadline = time.time() + args.train_hours * 3600; t = time.time(); it = it0
    for it in range(it0 + 1, args.train_steps + 1):
        x, tg = batch()
        for pg in opt.param_groups: pg["lr"] = 3e-4 * min(1.0, (args.train_steps - it) / (0.2 * args.train_steps) + 0.05)
        maps = G(F.interpolate(x, size=(NH, NW), mode="bilinear", align_corners=False, antialias=True))
        y = apply_maps(x, maps)
        # the teacher may move fine detail by a pixel: compare mostly the smooth (lighting) part
        l_low = F.l1_loss(blur(y, 4), blur(tg, 4)); l_full = F.l1_loss(y, tg)
        def tv(m): return (m[:, :, 1:] - m[:, :, :-1]).abs().mean() + (m[:, :, :, 1:] - m[:, :, :, :-1]).abs().mean()
        lg, bs = torch.log(maps[:, :3]), maps[:, 3:]
        def chroma(m): return m - m.mean(1, keepdim=True)
        # colour fixes should be one smooth tint, not patches (v2: blotches on bright clothes, reddish dark hair)
        smooth = tv(maps) + 4 * tv(chroma(lg)) + 4 * tv(chroma(bs))
        grey_bias = chroma(bs).abs().mean()            # an added colour shows most on dark hair: keep the offset grey
        # match colour in dark areas too (plain L1 barely sees them)
        cy, ct = chroma(blur(y, 4)), chroma(blur(tg, 4))
        l_col = F.l1_loss(cy, ct)
        loss = l_low + 0.2 * l_full + 0.5 * l_col + 0.1 * smooth + 0.5 * grey_bias
        opt.zero_grad(); loss.backward(); opt.step()
        if it % 200 == 0 or it == it0 + 1: log(f"train it {it} low {l_low.item():.4f} full {l_full.item():.4f} colour {l_col.item():.4f} greybias {grey_bias.item():.4f} {(time.time()-t)/(it-it0):.3f}s/it")
        if it % 1000 == 0 or time.time() > deadline: torch.save({"G": G.state_dict(), "opt": opt.state_dict(), "it": it}, ck + ".tmp"); os.replace(ck + ".tmp", ck)
        if time.time() > deadline: log("train: time budget reached"); break
    torch.save({"G": G.state_dict(), "opt": opt.state_dict(), "it": it}, ck); torch.save(G.state_dict(), f"{OUT}/relight_G.pt")

# ---------------------------------------------------------------- export + results grid
if "export" in STAGES:
    import numpy as np
    from PIL import Image
    G = Relight(); G.load_state_dict(torch.load(f"{OUT}/relight_G.pt", map_location="cpu")); G.eval()
    torch.onnx.export(G, (torch.zeros(1, 3, NH, NW),), f"{OUT}/relight.onnx", input_names=["image"], output_names=["maps"], opset_version=17, dynamo=False)
    json.dump({"input": [NW, NH], "input_range": "-1..1 RGB, NCHW, photo resized to input size",
               "output": "maps [1,6,NH/4,NW/4]: channels 0-2 gain, 3-5 bias. Upsample bilinear to full size; out = rgb01 * gain + bias",
               "strength": "blend: gain' = 1 + s*(gain-1), bias' = s*bias"}, open(f"{OUT}/relight.json", "w"), indent=1)
    keys = json.load(open(f"{OUT}/test_keys.json")) if os.path.exists(f"{OUT}/test_keys.json") else keys_ok()[1]
    rows = []; change = {"bad": [], "good": []}
    show = [k for k in keys if not k.startswith("g")][:8] + [k for k in keys if k.startswith("g")][:6]
    for k in keys:
        a = np.asarray(Image.open(f"{D}/{k}_a.png").convert("RGB").resize((W, H)))
        x = torch.from_numpy(a.astype(np.float32) / 127.5 - 1).permute(2, 0, 1)[None]
        with torch.no_grad(): y = apply_maps(x, G(F.interpolate(x, size=(NH, NW), mode="bilinear", align_corners=False, antialias=True)))
        y = ((y[0].permute(1, 2, 0).numpy() + 1) * 127.5).clip(0, 255).astype(np.uint8)
        tg = np.asarray(Image.open(f"{D}/{k}_t.png").convert("RGB").resize((W, H))).astype(np.float32)
        change["good" if k.startswith("g") else "bad"].append((np.abs(y.astype(np.float32) - a).mean(), np.abs(y.astype(np.float32) - tg).mean()))
        if k not in show: continue
        rows.append(np.concatenate([a, y, np.asarray(Image.open(f"{D}/{k}_t.png").convert("RGB").resize((W, H)))], 1))
    if rows:
        Image.fromarray(np.concatenate(rows, 0)).resize((3 * W // 2, len(rows) * H // 2)).save(f"{OUT}/results.jpg", quality=88)
    for g, v in change.items():
        if v: log(f"held-out {g}: mean change {np.mean([c for c, _ in v]):.1f}, distance to target {np.mean([d for _, d in v]):.1f} (0-255; well lit should change little)")
    log(f"export: relight.onnx {os.path.getsize(f'{OUT}/relight.onnx')/1e6:.2f} MB; results.jpg columns: input, our model, target (teacher; last rows: well lit, target = input)")

# ---------------------------------------------------------------- teacher check grid (first run)
if "grid" in STAGES:
    import numpy as np
    from PIL import Image
    ks = sorted(os.path.basename(f)[:-6] for f in glob.glob(f"{D}/*_t.png"))[:12]
    rows = [np.concatenate([np.asarray(Image.open(f"{D}/{k}_{s}.png").convert("RGB").resize((W, H))) for s in "at"], 1) for k in ks]
    if len(rows) % 2: rows.append(np.full_like(rows[0], 255))
    rows = [np.concatenate([rows[i], rows[i + 1]], 1) for i in range(0, len(rows), 2)]
    Image.fromarray(np.concatenate(rows, 0)).resize((rows[0].shape[1] // 2, len(rows) * H // 2)).save(f"{OUT}/teacher_check.jpg", quality=88)
    log("grid: teacher_check.jpg written (pairs of columns: before, teacher)")
log(f"all done in {(time.time()-T0)/3600:.2f} h")
