"""Shared pieces for exporting the skin classifier: the model wrapper that bakes preprocessing and
Grad-CAM into the graph, checkpoint loading, a reference autograd Grad-CAM, and a calibration reader."""
import sys
import warnings
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

warnings.filterwarnings("ignore")
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import efficientformer_v2  # noqa: E402,F401  registers custom_eformerv2_s2, efficientformerv2_l, ...
import timm  # noqa: E402

IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)


class SkinNet(nn.Module):
    """Raw pixels → the final 7x7 feature map (the tensor that is global-average-pooled).

    Only the backbone is exported to the phone. The classifier head (a linear layer) and the
    Grad-CAM are computed from this map in plain code (`apply_head`, mirrored in
    src/services/model/head.ts): exact, tiny, and it keeps the head in full precision even when
    the backbone is quantised. (Putting the head in the exported graph crashed XNNPACK.)"""

    def __init__(self, net: nn.Module):
        super().__init__()
        self.net = net
        self.register_buffer("mean", torch.tensor(IMAGENET_MEAN).view(1, 3, 1, 1) * 255.0)
        self.register_buffer("std", torch.tensor(IMAGENET_STD).view(1, 3, 1, 1) * 255.0)

    def forward(self, pixels):
        x = (pixels - self.mean) / self.std
        x = self.net.patch_embed(x)
        x = self.net.forward_tokens(x)
        return self.net.norm(x)  # [B, C, h, w]

    # kept for the verification code
    features = forward

    def classifier(self):
        """Weight/bias of the final linear layer(s); averages the heads when distillation is on."""
        head = self.net.head
        if getattr(self.net, "dist", False):
            dist = self.net.dist_head
            return (head.weight + dist.weight) / 2, (head.bias + dist.bias) / 2
        return head.weight, head.bias


def apply_head(feat, weight, bias):
    """Logits and per-class Grad-CAM from the feature map. Grad-CAM for class k is exactly
    ReLU(sum_c W[k,c] * A_c): the network ends in global-average-pool -> linear, so
    d(logit_k)/d(A_c) = W[k,c] / (h*w), a constant."""
    logits = F.linear(feat.mean(dim=(2, 3)), weight, bias)           # [B, K]
    cam = F.relu(torch.einsum("kc,bchw->bkhw", weight, feat))        # [B, K, h, w]
    return logits, cam


def top_class_cam(cam, k):
    """Normalise the map of class k to 0..1 exactly as the app does."""
    m = cam[:, k:k + 1]
    lo, hi = m.amin(dim=(2, 3), keepdim=True), m.amax(dim=(2, 3), keepdim=True)
    return (m - lo) / (hi - lo + 1e-8)


def load_network(args):
    ckpt, name, k = None, args.model, args.num_classes
    if args.checkpoint:
        ckpt = torch.load(args.checkpoint, map_location="cpu", weights_only=False)
        a = ckpt.get("args") if isinstance(ckpt, dict) else None
        name = name or getattr(a, "model", None) or "efficientformerv2_l"
        k = k or getattr(a, "nb_classes", None)
    if not (name and k):
        sys.exit("Need --model and --num-classes (not stored in the checkpoint).")
    net = timm.create_model(name, num_classes=k, distillation=False)
    if ckpt is not None:
        state = ckpt["model"] if "model" in ckpt else ckpt.get("state_dict", ckpt)
        missing, unexpected = net.load_state_dict(state, strict=False)
        # dist_head.* weights from distillation training are expected to be unused.
        missing = [m for m in missing]
        unexpected = [u for u in unexpected if not u.startswith("dist_head")]
        if missing or unexpected:
            sys.exit(f"Checkpoint does not match the architecture.\n  missing: {missing[:5]}\n  unexpected: {unexpected[:5]}")
        print(f"loaded {args.checkpoint}  ({name}, {k} classes)")
    else:
        print(f"RANDOM weights ({name}, {k} classes): output is meaningless, use for pipeline tests only")
    return net.eval(), name, k


def autograd_gradcam(model: SkinNet, pixels: torch.Tensor):
    """Reference Grad-CAM via real backprop, for verification."""
    feat = model.features(pixels).detach().requires_grad_(True)
    weight, bias = model.classifier()
    logits = F.linear(feat.mean(dim=(2, 3)), weight.detach(), bias.detach())
    top = int(logits.argmax(1))
    logits[0, top].backward()
    alpha = feat.grad.mean(dim=(2, 3), keepdim=True)  # global-average-pooled gradients
    cam = F.relu((alpha * feat).sum(1, keepdim=True)).detach()
    cam = (cam - cam.min()) / (cam.max() - cam.min() + 1e-8)
    return logits.detach(), cam


def preprocess_dir(directory: Path, size: int, limit: int = 64):
    from PIL import Image

    files = sorted(p for p in directory.rglob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png"})[:limit]
    if not files:
        sys.exit(f"No images found in {directory}")
    for f in files:
        im = Image.open(f).convert("RGB")
        w, h = im.size
        s = min(w, h)  # same centre-crop the app uses
        im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((size, size), Image.BILINEAR)
        yield {"pixels": np.asarray(im, dtype=np.float32).transpose(2, 0, 1)[None]}


