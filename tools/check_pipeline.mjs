// Checks the app's pure pipeline code in Node (no phone needed).
//   node tools/check_pipeline.mjs [fixtureDir] [headFixtureDir]
// fixtureDir (optional) holds <name>.jpg and <name>.rgb (the same image decoded by PIL) to verify
// that the JavaScript JPEG decoder + channel packing match the Python reference.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Bundle the dependency-free pipeline modules with esbuild, then import them.
const root = resolve(import.meta.dirname, '..');
const out = mkdtempSync(join(tmpdir(), 'skinclin-pipeline-'));
const { build } = await import('esbuild');
const entry = join(out, 'entry.ts');
const m = (f) => join(root, 'src/services/model', f).replace(/\\/g, '/');
writeFileSync(entry, ['postprocess', 'pixels', 'quality', 'head'].map((f) => `export * from '${m(f)}';`).join('\n'));
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: join(out, 'bundle.mjs'), logLevel: 'error' });
const { describeCam, isOutOfDistribution, normalizedEntropy, softmax, rgbToChw, estimateQuality, qualityMetrics, applyHead, decodeHead } = await import(pathToFileURL(join(out, 'bundle.mjs')).href);

const jpeg = createRequire(import.meta.url)('jpeg-js');
let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    console.log('PASS ', name);
    passed++;
  } catch (e) {
    console.log('FAIL ', name, '\n      ', e.message);
    process.exitCode = 1;
  }
};

// ── softmax / out-of-distribution ──
test('softmax sums to 1 and is stable for huge logits', () => {
  const p = softmax([1000, 999, 0]);
  assert.ok(Math.abs(p.reduce((a, b) => a + b) - 1) < 1e-12 && p[0] > p[1] && Number.isFinite(p[0]));
});
test('confident prediction is accepted', () => assert.equal(isOutOfDistribution(softmax([8, 0, 0, 0, 0, 0, 0, 0, 0, 0])), false));
test('flat prediction (23 classes) is rejected as out-of-distribution', () => {
  const flat = softmax(new Array(23).fill(0.1));
  assert.ok(normalizedEntropy(flat) > 0.99);
  assert.equal(isOutOfDistribution(flat), true);
});
test('low top confidence is rejected even with moderate entropy', () => {
  const p = new Array(23).fill((1 - 0.14) / 22);
  p[0] = 0.14;
  assert.equal(isOutOfDistribution(p), true);
});
test('spread across 3 plausible classes is NOT rejected', () => {
  const p = softmax([3, 2.6, 2.2, ...new Array(20).fill(-2)]);
  assert.equal(isOutOfDistribution(p), false);
});

// ── heatmap description ──
const grid = (peakRow, peakCol, size = 7) => Array.from({ length: size * size }, (_, i) => (Math.floor(i / size) === peakRow && i % size === peakCol ? 1 : 0.1));
test('heatmap peak in the centre', () => assert.match(describeCam(grid(3, 3), 7)[1].feature, /centre of the photo/));
test('heatmap peak top-left', () => assert.match(describeCam(grid(0, 0), 7)[1].feature, /upper left/));
test('heatmap peak bottom-right', () => assert.match(describeCam(grid(6, 6), 7)[1].feature, /lower right/));
test('coverage counts cells above 0.5', () => {
  const cam = new Array(49).fill(0).map((_, i) => (i < 12 ? 0.9 : 0.2));
  const [c] = describeCam(cam, 7);
  assert.equal(c.weight, 12 / 49);
  assert.equal(c.feature, 'Share of the photo highlighted');
});
test('all-zero heatmap does not crash', () => assert.equal(describeCam(new Array(49).fill(0), 7).length, 2));

// ── channel packing ──
test('rgbToChw reorders interleaved RGB to planar', () => {
  const out = rgbToChw([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 2);
  assert.deepEqual([...out], [1, 4, 7, 10, 2, 5, 8, 11, 3, 6, 9, 12]);
});

// ── real JPEG fixtures (optional) ──
const dir = process.argv[2];
if (dir && existsSync(`${dir}/sharp.jpg`)) {
  const loadFix = (name) => {
    const img = jpeg.decode(readFileSync(`${dir}/${name}.jpg`), { useTArray: true, formatAsRGBA: false });
    return { img, ref: readFileSync(`${dir}/${name}.rgb`), chw: rgbToChw(img.data, img.width) };
  };
  for (const name of ['sharp', 'blurry', 'dark', 'bright']) {
    test(`jpeg-js decode matches PIL (${name})`, () => {
      const { img, ref } = loadFix(name);
      assert.equal(img.width, 224);
      let sum = 0, max = 0;
      for (let i = 0; i < ref.length; i++) {
        const d = Math.abs(img.data[i] - ref[i]);
        sum += d;
        max = Math.max(max, d);
      }
      console.log(`       mean |diff| ${(sum / ref.length).toFixed(3)}, max ${max}`);
      assert.ok(sum / ref.length < 1.0, 'decoders disagree');
    });
  }
  const metrics = Object.fromEntries(['sharp', 'blurry', 'dark', 'bright'].map((n) => [n, qualityMetrics(loadFix(n).chw, 224)]));
  console.log('       quality metrics:', Object.entries(metrics).map(([n, m]) => `${n}: mean ${m.mean.toFixed(0)}, sharp ${m.sharpness.toFixed(0)}`).join(' | '));
  test('quality: sharp photo is Good', () => assert.equal(estimateQuality(loadFix('sharp').chw, 224), 'Good'));
  test('quality: blurry photo is not Good', () => assert.notEqual(estimateQuality(loadFix('blurry').chw, 224), 'Good'));
  test('quality: dark photo is Poor', () => assert.equal(estimateQuality(loadFix('dark').chw, 224), 'Poor'));
  test('quality: overexposed photo is not Good', () => assert.notEqual(estimateQuality(loadFix('bright').chw, 224), 'Good'));
  // hand the JS-decoded tensors to the Python parity check
  for (const n of ['sharp', 'blurry']) writeFileSync(`${dir}/${n}.js.f32`, Buffer.from(loadFix(n).chw.buffer));
}

// ── classifier head + Grad-CAM vs PyTorch (fixtures from tools/skinnet.py apply_head) ──
const headDir = process.argv[3];
if (headDir && existsSync(`${headDir}/head.json`)) {
  const head = decodeHead(JSON.parse(readFileSync(`${headDir}/head.json`, 'utf8')));
  const raw = readFileSync(`${headDir}/feat.f32`);
  const feat = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const want = JSON.parse(readFileSync(`${headDir}/expected.json`, 'utf8'));
  const got = applyHead(feat, head, 49);
  test('head: logits match PyTorch', () => {
    const d = Math.max(...want.logits.map((v, i) => Math.abs(v - got.logits[i])));
    console.log(`       max |logit diff| ${d.toExponential(2)}`);
    assert.ok(d < 1e-4);
  });
  test('head: top class matches PyTorch', () => assert.equal(got.top, want.top));
  test('head: normalised Grad-CAM matches PyTorch', () => {
    const d = Math.max(...want.cam.map((v, i) => Math.abs(v - got.cam[i])));
    console.log(`       max |cam diff| ${d.toExponential(2)}`);
    assert.ok(d < 1e-4);
    assert.ok(Math.min(...got.cam) >= 0 && Math.max(...got.cam) <= 1.000001);
  });
  test('head: wrong feature size is rejected', () => assert.throws(() => applyHead(new Float32Array(10), head, 49), /expected/));
  test('head: corrupt head file is rejected', () => assert.throws(() => decodeHead({ ...JSON.parse(readFileSync(`${headDir}/head.json`, 'utf8')), classes: 5 }), /does not match/));
}

console.log(`\n${passed} checks passed${process.exitCode ? ', SOME FAILED' : ''}`);
