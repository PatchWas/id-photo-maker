"""Export a BiRefNet-lite checkpoint to ONNX for the browser.

The deformable convs are written as GridSample + 1x1 Conv, one kernel row at a time (same maths
as torchvision.ops.deform_conv2d, stride 1, padding k//2), so the graph needs no GatherND grids and
fits a laptop GPU. Usage:
  python export_onnx.py out.onnx [weights.pt]   (no weights: the pinned pretrained model)
"""
import sys, torch, torch.nn.functional as F
from transformers import AutoModelForImageSegmentation

REV = 'aa62cd87eafb9cc43056d08ef3615a14628b831d'  # ZhengPeng7/BiRefNet_lite, MIT


def deform_rows(self, x):
    offset = self.offset_conv(x)
    mask = 2.0 * torch.sigmoid(self.modulator_conv(x))
    w = self.regular_conv.weight
    Cout, C, K, _ = w.shape
    pad = K // 2
    _, _, H, W = x.shape
    xf = x.float()
    off = offset.float().reshape(1, K, K, 2, H, W)
    m = mask.float().reshape(1, K, K, H, W)
    sx, sy = 2.0 / (W - 1), 2.0 / (H - 1)
    ys = torch.arange(H, dtype=torch.float32, device=x.device).reshape(1, 1, H, 1)
    xs = torch.arange(W, dtype=torch.float32, device=x.device).reshape(1, 1, 1, W)
    kx = torch.arange(K, dtype=torch.float32, device=x.device).reshape(1, K, 1, 1)
    acc = None
    for ky in range(K):
        dy, dx = off[:, ky, :, 0], off[:, ky, :, 1]  # [1,K,H,W]
        gx = (xs - pad + kx + dx) * sx - 1
        gy = (ys - pad + ky + dy) * sy - 1
        grid = torch.stack([gx, gy], -1).reshape(1, K * H, W, 2)
        samp = F.grid_sample(xf, grid, mode='bilinear', padding_mode='zeros', align_corners=True)  # [1,C,K*H,W]
        v = (samp * m[:, ky].reshape(1, 1, K * H, W)).to(x.dtype).reshape(1, C * K, H, W)
        y = F.conv2d(v, w[:, :, ky, :].reshape(Cout, C * K, 1, 1))
        acc = y if acc is None else acc + y
    if self.regular_conv.bias is not None:
        acc = acc + self.regular_conv.bias.reshape(1, -1, 1, 1)
    return acc


def load(weights=None):
    model = AutoModelForImageSegmentation.from_pretrained('ZhengPeng7/BiRefNet_lite', revision=REV, trust_remote_code=True)
    if weights:
        model.load_state_dict(torch.load(weights, map_location='cpu', weights_only=True))
    return model.eval().float()


def patch(model):
    for mod in model.modules():
        if type(mod).__name__ == 'DeformableConv2d':
            mod.forward = deform_rows.__get__(mod)


if __name__ == '__main__':
    model = load(sys.argv[2] if len(sys.argv) > 2 else None)
    patch(model)

    class Wrap(torch.nn.Module):
        def __init__(self, m):
            super().__init__()
            self.m = m

        def forward(self, x):
            return self.m(x)[-1]

    x = torch.randn(1, 3, 1024, 1024)
    torch.onnx.export(Wrap(model), (x,), sys.argv[1], input_names=['input_image'], output_names=['output_image'], opset_version=17, do_constant_folding=True, dynamo=False)
    print('exported', sys.argv[1])
