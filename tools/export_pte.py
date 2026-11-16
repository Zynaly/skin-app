#!/usr/bin/env python3
"""Export the trained skin classifier to an ExecuTorch .pte for on-device inference.

(ONNX Runtime was dropped: its React Native package still calls APIs that do not exist in React
Native 0.88's mandatory New Architecture. react-native-executorch targets it.)

The exported program is the BACKBONE only:

  input   pixels  float32 [1, 3, S, S]  RGB 0..255 (ImageNet normalisation is inside the graph)
  output  feat    float32 [1, C, h, w]  the final feature map (the tensor that is average-pooled)

The linear classifier and the Grad-CAM are computed from `feat` in plain code on the phone, using
the head weights written next to the model (skinclin.head.json). That is exact: the network ends in
global-average-pool -> linear, so Grad-CAM for class k = ReLU(sum_c W[k,c] * A_c). The script checks
it against real autograd Grad-CAM. (Keeping the head out of the graph avoids an XNNPACK crash and
keeps the classifier in full precision when the backbone is int8.)

Usage
  python tools/export_pte.py --checkpoint path/to/checkpoint.pth
  python tools/export_pte.py --random-init --model custom_eformerv2_s2 --num-classes 23    # pipeline test only
  add  --quantize static --calib-dir DIR   for int8 (smaller; the script reports int8-vs-fp32 agreement)
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import torch

from skinnet import HERE, SkinNet, apply_head, autograd_gradcam, load_network, preprocess_dir, top_class_cam


def lower(model, example, quantized_module=None):
    from executorch.backends.xnnpack.partition.xnnpack_partitioner import XnnpackPartitioner
    from executorch.exir import to_edge_transform_and_lower

    program = torch.export.export(quantized_module or model, (example,), strict=False)
    edge = to_edge_transform_and_lower(program, partitioner=[XnnpackPartitioner()])
    return edge.to_executorch()


def quantize(model, example, calib_dir, size):
    """PT2E static int8 quantisation with the XNNPACK quantiser, calibrated on real photos."""
    from executorch.backends.xnnpack.quantizer.xnnpack_quantizer import XNNPACKQuantizer, get_symmetric_quantization_config
    from torchao.quantization.pt2e.quantize_pt2e import convert_pt2e, prepare_pt2e

    quantizer = XNNPACKQuantizer().set_global(get_symmetric_quantization_config(is_per_channel=True))
    captured = torch.export.export(model, (example,), strict=False).module()
    prepared = prepare_pt2e(captured, quantizer)
    n = 0
    for feed in preprocess_dir(Path(calib_dir), size):
        prepared(torch.from_numpy(feed["pixels"]))
        n += 1
    print(f"calibrated on {n} photos")
    return convert_pt2e(prepared)


def run_pte(path, pixels):
    from executorch.runtime import Runtime

    method = Runtime.get().load_program(path).load_method("forward")
    return method.execute([pixels])[0].numpy()


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--checkpoint", help="trained .pth (dict with a 'model' state_dict)")
    p.add_argument("--random-init", action="store_true", help="export untrained weights (pipeline test only)")
    p.add_argument("--model", help="timm model name, e.g. custom_eformerv2_s2 (default: stored in checkpoint)")
    p.add_argument("--num-classes", type=int, help="number of classes (default: stored in checkpoint)")
    p.add_argument("--labels", default=str(HERE / "labels_dermnet23.json"), help="JSON list of class names, in training order")
    p.add_argument("--size", type=int, default=224)
    p.add_argument("--out-dir", default=str(HERE.parent / "assets" / "model"))
    p.add_argument("--quantize", choices=["none", "static"], default="none")
    p.add_argument("--calib-dir", help="folder of representative skin photos (for --quantize static)")
    args = p.parse_args()
    if not args.checkpoint and not args.random_init:
        p.error("pass --checkpoint, or --random-init for a pipeline test")
    if args.quantize == "static" and not args.calib_dir:
        p.error("--quantize static needs --calib-dir")

    net, name, k = load_network(args)
    labels = json.loads(Path(args.labels).read_text())
    if len(labels) != k:
        sys.exit(f"{len(labels)} labels but the model has {k} classes. Pass --labels with the right list (training order).")

    model = SkinNet(net).eval()
    example = torch.rand(1, 3, args.size, args.size) * 255
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    final = out_dir / "skinclin.pte"
    fp32_tmp = out_dir / "skinclin.fp32.pte"

    print("lowering fp32 to ExecuTorch/XNNPACK …")
    fp32_tmp.write_bytes(lower(model, example).buffer)
    print(f"fp32 program {fp32_tmp.stat().st_size / 1e6:.1f} MB")
    if args.quantize == "static":
        print("quantising to int8 …")
        qmodule = quantize(model, example, args.calib_dir, args.size)
        final.write_bytes(lower(model, example, qmodule).buffer)
    else:
        final.write_bytes(fp32_tmp.read_bytes())
    print(f"final program {final.name}  {final.stat().st_size / 1e6:.1f} MB  (quantize={args.quantize})")

    # ── verification on the host runtime ──
    weight, bias = (t.detach() for t in model.classifier())
    torch.manual_seed(0)
    worst_feat, worst_logit, worst_cam, agree, trials = 0.0, 0.0, 0.0, 0, 6
    for _ in range(trials):
        x = torch.rand(1, 3, args.size, args.size) * 255
        with torch.no_grad():
            ref_feat = model(x)
            ref_logits, _ = apply_head(ref_feat, weight, bias)
        feat = run_pte(str(final), x)
        logits, cam = apply_head(torch.from_numpy(feat), weight, bias)
        top = int(logits.argmax())
        _, auto_cam = autograd_gradcam(model, x)
        worst_feat = max(worst_feat, float(np.abs(feat - ref_feat.numpy()).max()))
        worst_logit = max(worst_logit, float((logits - ref_logits).abs().max()))
        worst_cam = max(worst_cam, float((top_class_cam(cam, top) - auto_cam).abs().max()))
        agree += int(top == int(ref_logits.argmax()))
    print(f"verify: max |feature diff| .pte vs PyTorch = {worst_feat:.2e}; max |logit diff| = {worst_logit:.2e}; "
          f"max |cam diff| vs autograd Grad-CAM = {worst_cam:.2e}; top-1 agreement {agree}/{trials}")
    print(f"        feature map shape: {feat.shape}")

    if args.quantize == "static":
        same, n = 0, 0
        for feed in preprocess_dir(Path(args.calib_dir), args.size, limit=32):
            px = torch.from_numpy(feed["pixels"])
            a, _ = apply_head(torch.from_numpy(run_pte(str(fp32_tmp), px)), weight, bias)
            b, _ = apply_head(torch.from_numpy(run_pte(str(final), px)), weight, bias)
            same += int(a.argmax() == b.argmax())
            n += 1
        print(f"int8 vs fp32 on {n} real photos: top-1 agreement {same / n:.0%}")
        if same / n < 0.95:
            print("WARNING: int8 changes the prediction too often. Use more/better calibration photos or ship fp32 (--quantize none).")
    fp32_tmp.unlink()

    import base64
    f32 = lambda t: base64.b64encode(t.float().contiguous().numpy().tobytes()).decode()
    (out_dir / "skinclin.head.json").write_text(json.dumps({
        "classes": k, "channels": int(weight.shape[1]), "weight": f32(weight), "bias": f32(bias)}))

    meta = {
        "name": "skinclin",
        "runtime": "executorch",
        "architecture": name,
        "inputSize": args.size,
        "numClasses": k,
        "camSize": int(feat.shape[-1]),
        "labels": labels,
        "inputs": {"pixels": "float32 [1,3,S,S] RGB 0..255"},
        "outputs": {"feat": "float32 [1,C,h,w] final feature map; classifier + Grad-CAM in skinclin.head.json / head.ts"},
        "channels": int(weight.shape[1]),
        "quantize": args.quantize,
        "sizeBytes": final.stat().st_size,
        "sha256": hashlib.sha256(final.read_bytes()).hexdigest(),
        "trained": bool(args.checkpoint),
        "checkpoint": Path(args.checkpoint).name if args.checkpoint else None,
    }
    (out_dir / "skinclin.meta.json").write_text(json.dumps(meta, indent=2))
    print(f"wrote {out_dir / 'skinclin.meta.json'}")
    if not args.checkpoint:
        print("\nWARNING: random weights. The app will treat this as a demo model. Re-run with --checkpoint for the real one.")


if __name__ == "__main__":
    main()
