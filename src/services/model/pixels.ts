/** Interleaved RGB bytes (jpeg-js output) → channel-first float32 [3*S*S] holding 0..255. */
export function rgbToChw(rgb: ArrayLike<number>, size: number): Float32Array {
  const plane = size * size;
  const out = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    out[i] = rgb[i * 3];
    out[plane + i] = rgb[i * 3 + 1];
    out[2 * plane + i] = rgb[i * 3 + 2];
  }
  return out;
}
