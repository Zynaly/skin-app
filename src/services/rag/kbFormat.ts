// Knowledge-index format and search. Pure code (no app or native imports) so it is testable in Node.
// The index is produced by tools/build_kb.py.

export interface KbSource {
  title: string;
  edition: string;
  publisher: string;
  /** Web sources: the page the passage came from (shown as a tappable reference). */
  url?: string;
  license?: string;
}

export interface KbChunk {
  s: number; // index into sources
  p: number; // page number in the book (0 for web pages)
  h?: string; // section heading (web pages)
  t: string; // passage text
}

export interface Kb {
  version: number;
  embeddingModel: string;
  dim: number;
  createdAt: string;
  sources: KbSource[];
  chunks: KbChunk[];
  vectors: Int8Array; // [n * dim], unit vectors quantised per row
  scales: Float32Array; // [n]
}

export interface Hit {
  index: number;
  score: number; // cosine similarity, -1..1
  chunk: KbChunk;
  source: KbSource;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = (() => {
  const t = new Uint8Array(256).fill(255);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

/** Fast base64 → bytes (Hermes' atob is slow and allocates a full binary string for big inputs). */
export function base64ToBytes(b64: string): Uint8Array {
  let len = b64.length;
  while (len > 0 && b64.charCodeAt(len - 1) === 61) len--; // strip '=' padding
  const out = new Uint8Array(Math.floor((len * 3) / 4));
  let o = 0;
  for (let i = 0; i < len; i += 4) {
    const a = LOOKUP[b64.charCodeAt(i)];
    const b = LOOKUP[b64.charCodeAt(i + 1)];
    const c = i + 2 < len ? LOOKUP[b64.charCodeAt(i + 2)] : 0;
    const d = i + 3 < len ? LOOKUP[b64.charCodeAt(i + 3)] : 0;
    if (a === 255 || b === 255 || c === 255 || d === 255) throw new Error('Invalid base64 in knowledge index');
    out[o++] = (a << 2) | (b >> 4);
    if (o < out.length) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (o < out.length) out[o++] = ((c & 3) << 6) | d;
  }
  return out;
}

/** Parse and validate a kb.json string. Throws a readable error if it is malformed. */
export function parseKb(json: string): Kb {
  let raw: any;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('The knowledge file is not valid JSON (download may be incomplete or a link page).');
  }
  if (raw?.version !== 1 || !Array.isArray(raw.chunks) || !Array.isArray(raw.sources) || typeof raw.vectors !== 'string' || typeof raw.scales !== 'string') {
    throw new Error('Unsupported knowledge file format.');
  }
  const bytes = base64ToBytes(raw.vectors);
  const scaleBytes = base64ToBytes(raw.scales);
  const n = raw.chunks.length;
  const dim = raw.dim as number;
  if (!(dim > 0) || bytes.length !== n * dim || scaleBytes.length !== n * 4) {
    throw new Error('The knowledge file is corrupted (sizes do not match).');
  }
  // copy into aligned buffers (a Uint8Array view may start at an odd offset)
  const scales = new Float32Array(n);
  new Uint8Array(scales.buffer).set(scaleBytes);
  return {
    version: 1,
    embeddingModel: raw.embeddingModel,
    dim,
    createdAt: raw.createdAt,
    sources: raw.sources,
    chunks: raw.chunks,
    vectors: new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length),
    scales,
  };
}

export function normalize(v: ArrayLike<number>): Float32Array {
  const out = Float32Array.from(v as ArrayLike<number> as number[]);
  let norm = 0;
  for (let i = 0; i < out.length; i++) norm += out[i] * out[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

/** Top-k passages by cosine similarity. `query` must have the index's dimension. */
export function search(kb: Kb, query: ArrayLike<number>, k = 5, minScore = -1): Hit[] {
  if (query.length !== kb.dim) throw new Error(`Query has ${query.length} dims but the index has ${kb.dim}.`);
  const q = normalize(query);
  const n = kb.chunks.length;
  const top: { i: number; s: number }[] = [];
  let floor = -Infinity;
  for (let i = 0; i < n; i++) {
    const base = i * kb.dim;
    let dot = 0;
    for (let j = 0; j < kb.dim; j++) dot += kb.vectors[base + j] * q[j];
    const score = dot * kb.scales[i];
    if (score < minScore || (top.length === k && score <= floor)) continue;
    top.push({ i, s: score });
    top.sort((a, b) => b.s - a.s);
    if (top.length > k) top.pop();
    if (top.length === k) floor = top[k - 1].s;
  }
  return top.map(({ i, s }) => ({ index: i, score: s, chunk: kb.chunks[i], source: kb.sources[kb.chunks[i].s] }));
}

/**
 * Turn a Google Drive share link into a direct-download link. Other URLs pass through unchanged.
 *   https://drive.google.com/file/d/<id>/view?usp=sharing  →  https://drive.google.com/uc?export=download&id=<id>
 */
export function normalizeDownloadUrl(url: string): string {
  const u = url.trim();
  const m = u.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/([\w-]+)|open\?(?:[^#]*&)?id=([\w-]+)|uc\?(?:[^#]*&)?id=([\w-]+))/);
  const id = m?.[1] ?? m?.[2] ?? m?.[3];
  return id ? `https://drive.google.com/uc?export=download&id=${id}` : u;
}
