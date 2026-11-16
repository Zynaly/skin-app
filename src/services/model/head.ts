// The classifier head and Grad-CAM, computed from the backbone's final feature map.
// Pure code (no app or native imports) so it is testable in Node. Mirrors `apply_head` in
// tools/skinnet.py exactly. The network ends in global-average-pool → linear, so Grad-CAM for
// class k is ReLU(Σ_c W[k,c]·A_c); no gradients are needed.

import { base64ToBytes } from '../rag/kbFormat';

export interface Head {
  classes: number;
  channels: number;
  weight: Float32Array; // [classes * channels], row-major
  bias: Float32Array; // [classes]
}

const f32 = (b64: string): Float32Array => {
  const bytes = base64ToBytes(b64);
  const out = new Float32Array(bytes.length / 4);
  new Uint8Array(out.buffer).set(bytes); // copy: a view over `bytes` may be misaligned
  return out;
};

/** Decode the head weights written by tools/export_pte.py (skinclin.head.json). */
export function decodeHead(raw: { classes: number; channels: number; weight: string; bias: string }): Head {
  const head: Head = { classes: raw.classes, channels: raw.channels, weight: f32(raw.weight), bias: f32(raw.bias) };
  if (head.weight.length !== head.classes * head.channels || head.bias.length !== head.classes) {
    throw new Error('The model head file does not match its declared size.');
  }
  return head;
}

export interface HeadOutput {
  logits: Float32Array;
  top: number;
  /** Grad-CAM of the top class, min-max normalised to 0..1, row-major [h*w]. */
  cam: Float32Array;
}

/** `feat` is the feature map [channels, h, w] flattened channel-first; `hw` = h*w. */
export function applyHead(feat: ArrayLike<number>, head: Head, hw: number): HeadOutput {
  const { classes, channels, weight, bias } = head;
  if (feat.length !== channels * hw) throw new Error(`Feature map has ${feat.length} values, expected ${channels * hw}.`);

  const pooled = new Float32Array(channels);
  for (let c = 0; c < channels; c++) {
    let sum = 0;
    for (let p = 0; p < hw; p++) sum += feat[c * hw + p];
    pooled[c] = sum / hw;
  }

  const logits = new Float32Array(classes);
  let top = 0;
  for (let k = 0; k < classes; k++) {
    let sum = bias[k];
    for (let c = 0; c < channels; c++) sum += weight[k * channels + c] * pooled[c];
    logits[k] = sum;
    if (sum > logits[top]) top = k;
  }

  const cam = new Float32Array(hw);
  for (let p = 0; p < hw; p++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += weight[top * channels + c] * feat[c * hw + p];
    cam[p] = sum > 0 ? sum : 0; // ReLU
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (let p = 0; p < hw; p++) {
    lo = Math.min(lo, cam[p]);
    hi = Math.max(hi, cam[p]);
  }
  for (let p = 0; p < hw; p++) cam[p] = (cam[p] - lo) / (hi - lo + 1e-8);

  return { logits, top, cam };
}
