// Checks the app's knowledge-index code against a real kb.json (built by tools/build_kb.py).
//   node tools/check_rag.mjs kb.json queries.json
// queries.json: [{q, expectPage, vec: number[768]}]  (query embeddings made with RETRIEVAL_QUERY)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const out = mkdtempSync(join(tmpdir(), 'skinclin-rag-'));
execFileSync(join(root, 'node_modules/.bin/tsc'), [join(root, 'src/services/rag/kbFormat.ts'), '--outDir', out, '--ignoreConfig', '--module', 'esnext', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck'], { stdio: 'inherit' });
writeFileSync(join(out, 'package.json'), '{"type":"module"}');
const { base64ToBytes, normalizeDownloadUrl, parseKb, search } = await import(pathToFileURL(join(out, 'kbFormat.js')).href);

let failed = 0;
const test = (name, fn) => {
  try { fn(); console.log('PASS ', name); } catch (e) { failed++; console.log('FAIL ', name, '\n      ', e.message); }
};

test('base64ToBytes matches Buffer for all padding lengths', () => {
  for (const n of [0, 1, 2, 3, 4, 5, 100, 1001]) {
    const buf = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255));
    assert.deepEqual([...base64ToBytes(buf.toString('base64'))], [...buf]);
  }
});
test('Google Drive share links become direct-download links', () => {
  const direct = 'https://drive.google.com/uc?export=download&id=1AbC_dEf-123';
  assert.equal(normalizeDownloadUrl('https://drive.google.com/file/d/1AbC_dEf-123/view?usp=sharing'), direct);
  assert.equal(normalizeDownloadUrl('https://drive.google.com/open?id=1AbC_dEf-123'), direct);
  assert.equal(normalizeDownloadUrl(direct), direct);
  assert.equal(normalizeDownloadUrl('https://example.com/kb.json'), 'https://example.com/kb.json');
});
test('rejects invalid base64', () => assert.throws(() => base64ToBytes('@@@@')));
test('parseKb rejects non-JSON (e.g. an HTML page from a bad link)', () => assert.throws(() => parseKb('<html>Sign in</html>'), /not valid JSON/));
test('parseKb rejects an unknown format', () => assert.throws(() => parseKb('{"version":2}'), /Unsupported/));

const raw = readFileSync(process.argv[2], 'utf8');
const kb = parseKb(raw);
test('parseKb loads the real index', () => assert.ok(kb.chunks.length > 0 && kb.vectors.length === kb.chunks.length * kb.dim));
test('parseKb detects truncated vectors', () => {
  const bad = JSON.parse(raw);
  bad.vectors = bad.vectors.slice(0, bad.vectors.length - 8);
  assert.throws(() => parseKb(JSON.stringify(bad)), /corrupted/);
});

const queries = JSON.parse(readFileSync(process.argv[3], 'utf8'));
let top1 = 0;
for (const { q, expectPage, vec, numpyTop } of queries) {
  test(`retrieves page ${expectPage} for "${q}"`, () => {
    const hits = search(kb, vec, 3);
    top1 += hits[0].chunk.p === expectPage ? 1 : 0;
    assert.equal(hits[0].chunk.p, expectPage, `got page ${hits[0].chunk.p} (score ${hits[0].score.toFixed(3)})`);
    // identical to an independent NumPy computation
    assert.equal(hits[0].index, numpyTop[0][0]);
    assert.ok(Math.abs(hits[0].score - numpyTop[0][1]) < 1e-4, `score ${hits[0].score} vs numpy ${numpyTop[0][1]}`);
  });
}
test('minScore filters weak matches', () => assert.equal(search(kb, queries[0].vec, 3, 0.99).length, 0));
test('wrong query dimension is rejected', () => assert.throws(() => search(kb, [1, 2, 3]), /dims/));

const lat = (() => { const t = performance.now(); for (let i = 0; i < 20; i++) search(kb, queries[0].vec, 5); return (performance.now() - t) / 20; })();
console.log(`\nsearch latency: ${lat.toFixed(2)} ms for ${kb.chunks.length} passages (scales linearly: ~${(lat / kb.chunks.length * 20000).toFixed(0)} ms for 20,000 on this CPU)`);
console.log(failed ? `${failed} FAILED` : 'all checks passed');
process.exit(failed ? 1 : 0);
