// Pure post-processing of model outputs. No app or native imports, so it can be unit-tested in Node.

import type { Feature } from '../../types';

// Out-of-distribution guards, same defaults as the repo's inference script (src/inference_cam.py).
export const OOD_MIN_CONFIDENCE = 0.15;
export const OOD_MAX_ENTROPY = 0.8; // normalised to 0..1

export function softmax(logits: ArrayLike<number>): number[] {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) max = Math.max(max, logits[i]);
  const e = Array.from({ length: logits.length }, (_, i) => Math.exp(logits[i] - max));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / sum);
}

export const normalizedEntropy = (p: number[]) =>
  -p.reduce((s, v) => s + (v > 0 ? v * Math.log(v) : 0), 0) / Math.log(p.length);

/** True when the output looks like "not a recognisable skin condition" (flat or very low confidence). */
export const isOutOfDistribution = (probs: number[]) =>
  Math.max(...probs) < OOD_MIN_CONFIDENCE || normalizedEntropy(probs) > OOD_MAX_ENTROPY;

const REGION_ROWS = ['upper', 'middle', 'lower'];
const REGION_COLS = ['left', 'centre', 'right'];

/** Measured facts about the heatmap: how much of the photo it covers and where it peaks. */
export function describeCam(cam: ArrayLike<number>, size: number): Feature[] {
  let covered = 0;
  let peak = -Infinity;
  let peakIndex = 0;
  for (let i = 0; i < cam.length; i++) {
    if (cam[i] > 0.5) covered++;
    if (cam[i] > peak) {
      peak = cam[i];
      peakIndex = i;
    }
  }
  const row = Math.min(2, Math.floor(((Math.floor(peakIndex / size) + 0.5) / size) * 3));
  const col = Math.min(2, Math.floor((((peakIndex % size) + 0.5) / size) * 3));
  const region = row === 1 && col === 1 ? 'centre of the photo' : `${REGION_ROWS[row]} ${REGION_COLS[col]} of the photo`;
  const coverage = covered / cam.length;
  return [
    { feature: 'Share of the photo highlighted', weight: coverage },
    { feature: `Strongest attention: ${region}` },
  ];
}
