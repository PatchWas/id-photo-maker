"""Turn LivePortrait (MIT, github.com/KwaiVGI/LivePortrait) into the files behind the Posture button.

The app runs the model in the browser, so the 520 MB of PyTorch weights become five ONNX files of
about 131 MB together, run one after the other to keep memory low:

  motion  picture -> head pose, expression and key points
  stitch  moves the new key points a little, so the neck still fits the shoulders
  bend    picture + old and new key points -> bent features
  middle  the first half of the drawing network (most of its weights, small pictures)
  draw    the second half (few weights, large pictures) -> 512x512 picture

What changes on the way (the picture stays the same to the eye):
  - 3D convolutions become 2D ones over the depth slices. The sums are identical, but WebGPU has no
    fast 3D convolution, and one huge step could make a slow graphics chip time out.
  - Conv inputs are padded to a multiple of 4 channels (WebGPU bug, see scripts/prepare_outfit.py).
  - Large weights are stored as 8-bit numbers with a scale per channel. They are full numbers again
    when the model runs.

LivePortrait's InsightFace detector is for non-commercial use only: it is not loaded or needed here.

Usage: python3 export.py /path/to/LivePortrait out_dir
  /path/to/LivePortrait holds the code and pretrained_weights/liveportrait (huggingface.co/KwaiVGI/LivePortrait)
  needs `pip install torch onnx onnxruntime pyyaml numpy opencv-python-headless rich tyro`
"""
import hashlib
import os
import sys
import tempfile
import types

import cv2
import numpy as np
import onnx
import torch
from onnx import TensorProto, helper, numpy_helper, shape_inference
from onnx.utils import extract_model

LIMIT = 64e6  # bytes; no step reads more than this, which every WebGPU device allows


def export(lp, tmp):
    sys.path.insert(0, lp)
    stub = types.ModuleType("src.utils.face_analysis_diy")
    stub.FaceAnalysisDIY = object
    sys.modules["src.utils.face_analysis_diy"] = stub
    from src.config.inference_config import InferenceConfig
    from src.live_portrait_wrapper import LivePortraitWrapper

    cfg = InferenceConfig()
    cfg.flag_force_cpu, cfg.flag_use_half_precision = True, False
    w = LivePortraitWrapper(inference_cfg=cfg)
    for net in (w.motion_extractor, w.appearance_feature_extractor, w.warping_module, w.spade_generator):
        for m in net.modules():
            try:
                torch.nn.utils.remove_spectral_norm(m)
            except ValueError:
                pass

    class Motion(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.m = w.motion_extractor

        def forward(self, x):
            o = self.m(x)
            return tuple(o[k] for k in ("pitch", "yaw", "roll", "t", "exp", "scale", "kp"))

    class Redraw(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.f, self.w, self.g = w.appearance_feature_extractor, w.warping_module, w.spade_generator

        def forward(self, x, a, b):
            return self.g(feature=self.w(self.f(x), kp_source=a, kp_driving=b)["out"])

    x, k = torch.rand(1, 3, 256, 256), torch.rand(1, 21, 3) * 0.4 - 0.2
    opts = dict(opset_version=20, dynamo=False)
    with torch.no_grad():
        torch.onnx.export(Motion().eval(), (x,), f"{tmp}/motion.onnx", input_names=["image"], output_names=["pitch", "yaw", "roll", "t", "exp", "scale", "kp"], **opts)
        torch.onnx.export(Redraw().eval(), (x, k, k + 0.01), f"{tmp}/redraw.onnx", input_names=["image", "from", "to"], output_names=["out"], **opts)
        torch.onnx.export(w.stitching_retargeting_module["stitching"].eval(), (torch.rand(1, 126),), f"{tmp}/stitch.onnx", input_names=["x"], output_names=["delta"], **opts)


def flatten_conv3d(m):
    """Conv3d over (C, D, H, W) = Conv2d over D pictures whose channels are the kd neighbouring slices."""
    m = shape_inference.infer_shapes(m)
    g = m.graph
    shapes = {v.name: [d.dim_value for d in v.type.tensor_type.shape.dim] for v in [*g.value_info, *g.input]}
    inits = {t.name: t for t in g.initializer}
    out, count = [], 0

    def const(a):
        nonlocal count
        count += 1
        g.initializer.append(numpy_helper.from_array(np.asarray(a, np.int64), f"flat_{count}"))
        return f"flat_{count}"

    def add(op, inputs, name, **attrs):
        out.append(helper.make_node(op, inputs, [name], name=name, **attrs))
        return name

    for n in g.node:
        if n.op_type != "Conv" or len(inits[n.input[1]].dims) != 5:
            out.append(n)
            continue
        w = numpy_helper.to_array(inits[n.input[1]])
        o, c, kd, kh, kw = w.shape
        _, _, depth, height, width = shapes[n.input[0]]
        p, b = (kd - 1) // 2, n.output[0]
        weight = numpy_helper.from_array(w.transpose(0, 2, 1, 3, 4).reshape(o, kd * c, kh, kw).copy(), n.input[1] + "_2d")
        g.initializer.remove(inits[n.input[1]])
        g.initializer.append(weight)
        x = add("Reshape", [n.input[0], const([c, depth, height, width])], b + "_r")
        x = add("Transpose", [x], b + "_t", perm=[1, 0, 2, 3])
        if p:
            x = add("Pad", [x, const([p, 0, 0, 0, p, 0, 0, 0])], b + "_p")
        per = max(1, int(LIMIT // (kd * c * height * width * 4)))
        parts = []
        for a in range(0, depth, per):
            e = min(depth, a + per)
            s = [add("Slice", [x, const([a + k]), const([e + k]), const([0])], f"{b}_s{a}_{k}") for k in range(kd)] if kd > 1 or per < depth else [x]
            y = add("Concat", s, f"{b}_c{a}", axis=1) if len(s) > 1 else s[0]
            parts.append(add("Conv", [y, weight.name, *n.input[2:]], f"{b}_o{a}", kernel_shape=[kh, kw], pads=[(kh - 1) // 2, (kw - 1) // 2] * 2))
        assert len(parts) <= 7, "WebGPU allows 8 buffers per step"
        y = add("Concat", parts, b + "_j", axis=0) if len(parts) > 1 else parts[0]
        y = add("Transpose", [y], b + "_u", perm=[1, 0, 2, 3])
        add("Reshape", [y, const([1, o, depth, height, width])], b)
    del g.node[:], g.value_info[:]
    g.node.extend(out)
    return m


def channels_by_4(m):
    g = m.graph
    inits = {t.name: t for t in g.initializer}
    nodes, padded = [], {}
    for n in g.node:
        if n.op_type == "Conv" and n.input[1] in inits:
            w = numpy_helper.to_array(inits[n.input[1]])
            extra = -w.shape[1] % 4 if not any(a.name == "group" and a.i > 1 for a in n.attribute) else 0
            if n.input[1] in padded or extra:
                if n.input[1] not in padded:  # several chunks may share one weight
                    padded[n.input[1]] = extra
                    inits[n.input[1]].CopyFrom(numpy_helper.from_array(np.concatenate([w, np.zeros((w.shape[0], extra, *w.shape[2:]), w.dtype)], 1), n.input[1]))
                name = n.output[0] + "_c4"
                g.initializer.append(numpy_helper.from_array(np.array([0, 0, 0, 0, 0, padded[n.input[1]], 0, 0], np.int64), name + "_n"))
                nodes.append(helper.make_node("Pad", [n.input[0], name + "_n"], [name], name=name))
                n.input[0] = name
        nodes.append(n)
    del g.node[:]
    g.node.extend(nodes)
    return m


def pack(m):
    """Large weights as int8 with one scale per output channel."""
    g = m.graph
    use = {i: (n.op_type, k) for n in g.node for k, i in enumerate(n.input)}
    keep, first = [], []
    for t in g.initializer:
        a = numpy_helper.to_array(t)
        if a.dtype != np.float32 or a.size <= 4096 or a.ndim < 2:
            keep.append(t)
            continue
        axis = 1 if use[t.name] == ("MatMul", 1) else 0
        scale = np.maximum(np.abs(a).max(axis=tuple(i for i in range(a.ndim) if i != axis), keepdims=True) / 127, 1e-9).astype(np.float32)
        keep += [numpy_helper.from_array(np.clip(np.round(a / scale), -127, 127).astype(np.int8), t.name + "_q"), numpy_helper.from_array(scale, t.name + "_s")]
        first += [helper.make_node("Cast", [t.name + "_q"], [t.name + "_f"], to=TensorProto.FLOAT), helper.make_node("Mul", [t.name + "_f", t.name + "_s"], [t.name])]
    rest = list(g.node)
    del g.initializer[:], g.node[:]
    g.initializer.extend(keep)
    g.node.extend(first + rest)
    return m


def rename(m, names):
    for n in m.graph.node:
        n.input[:] = [names.get(i, i) for i in n.input]
        n.output[:] = [names.get(o, o) for o in n.output]
    for v in [*m.graph.input, *m.graph.output]:
        v.name = names.get(v.name, v.name)
    return m


def main(lp, out):
    lp, out = os.path.abspath(lp), os.path.abspath(out)
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        export(lp, tmp)
        whole = f"{tmp}/redraw2.onnx"
        onnx.save(channels_by_4(flatten_conv3d(onnx.load(f"{tmp}/redraw.onnx"))), whole)
        nodes = {n.name: n for n in onnx.load(whole).graph.node}
        feat = nodes["/g/fc/Conv"].input[0]  # bent features, also used by every later layer
        half = nodes["/g/up/Resize"].input[0]  # after the six middle blocks
        names = {feat: "feat", half: "half"}
        cuts = {"bend": (["image", "from", "to"], [feat]), "middle": ([feat], [half]), "draw": ([half, feat], ["out"])}
        for name, (i, o) in cuts.items():
            extract_model(whole, f"{tmp}/{name}.onnx", i, o)
        for name in ("motion", "stitch", *cuts):
            m = pack(channels_by_4(onnx.load(f"{tmp}/{name}.onnx")) if name in ("motion", "stitch") else onnx.load(f"{tmp}/{name}.onnx"))
            m = rename(m, names)
            onnx.checker.check_model(m)
            onnx.save(m, f"{out}/{name}.onnx")
            data = open(f"{out}/{name}.onnx", "rb").read()
            print(f"  {name}: {{ bytes: {len(data)}, sha256: '{hashlib.sha256(data).hexdigest()}' }},")
        check(lp, tmp, out)


def check(lp, tmp, out):
    """The files must draw what the original draws."""
    import onnxruntime as ort

    run = lambda f, feed: ort.InferenceSession(f).run(None, feed)
    photo = cv2.imread(f"{lp}/assets/examples/source/s9.jpg")[..., ::-1]
    x = (cv2.resize(photo, (256, 256), interpolation=cv2.INTER_AREA) / 255).astype(np.float32).transpose(2, 0, 1)[None]
    _, _, _, _, exp, scale, kp = run(f"{tmp}/motion.onnx", {"image": x})
    a = (scale[0] * (kp + exp)).reshape(1, 21, 3)
    feed = {"image": x, "from": a, "to": a + np.float32([0.03, 0, 0])}
    want = run(f"{tmp}/redraw.onnx", feed)[0]
    feat = run(f"{out}/bend.onnx", feed)[0]
    got = run(f"{out}/draw.onnx", {"half": run(f"{out}/middle.onnx", {"feat": feat})[0], "feat": feat})[0]
    print(f"mean difference to the original: {np.abs(got - want).mean() * 255:.2f} of 255")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
