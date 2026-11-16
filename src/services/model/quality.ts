import type { AnalysisResult } from '../../types';

/**
 * Cheap capture-quality estimate from the model's own input pixels: exposure and sharpness
 * (variance of the Laplacian). A heuristic to prompt a retake, not a clinical measure.
 */
export function qualityMetrics(chw: Float32Array, size: number) {
  const plane = size * size;
  const gray = new Float32Array(plane);
  let sum = 0;
  for (let i = 0; i < plane; i++) {
    gray[i] = 0.299 * chw[i] + 0.587 * chw[plane + i] + 0.114 * chw[2 * plane + i];
    sum += gray[i];
  }
  const mean = sum / plane;

  let n = 0;
  let acc = 0;
  let accSq = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - size] - gray[i + size];
      acc += lap;
      accSq += lap * lap;
      n++;
    }
  }
  return { mean, sharpness: accSq / n - (acc / n) ** 2 };
}

export function estimateQuality(chw: Float32Array, size: number): AnalysisResult['quality'] {
  const { mean, sharpness } = qualityMetrics(chw, size);
  if (mean < 45 || mean > 235 || sharpness < 10) return 'Poor';
  if (mean < 70 || mean > 215 || sharpness < 30) return 'Fair';
  return 'Good';
}
