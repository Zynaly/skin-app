// Retrieval quality on a real web-source index.
//   node tools/check_rag_web.mjs kb.json queries.json [minScore=0.62]
// queries.json: { relevant: [{q, expectTitle: [substring...], vec}], offTopic: [{q, vec}] }
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const out = mkdtempSync(join(tmpdir(), 'skinclin-ragweb-'));
const { build } = await import('esbuild');
await build({ entryPoints: [join(root, 'src/services/rag/kbFormat.ts')], bundle: true, platform: 'node', format: 'esm', outfile: join(out, 'kb.mjs'), logLevel: 'error' });
const { parseKb, search } = await import(pathToFileURL(join(out, 'kb.mjs')).href);

const kb = parseKb(readFileSync(process.argv[2], 'utf8'));
const { relevant, offTopic } = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const minScore = Number(process.argv[4] ?? 0.62);
let hit1 = 0, hit3 = 0, kept = 0;
console.log(`index: ${kb.chunks.length} passages from ${kb.sources.length} sources\n`);
for (const { q, expectTitle, vec } of relevant) {
  const hits = search(kb, vec, 3);
  const match = (h) => expectTitle.some((t) => h.source.title.toLowerCase().includes(t.toLowerCase()));
  const ok1 = match(hits[0]), ok3 = hits.some(match);
  hit1 += ok1; hit3 += ok3; kept += hits[0].score >= minScore;
  console.log(`${ok1 ? 'PASS' : ok3 ? 'top3' : 'MISS'}  ${hits[0].score.toFixed(3)}  ${q.slice(0, 52).padEnd(52)} → ${hits[0].source.title.slice(0, 34)} | ${(hits[0].chunk.h ?? '').slice(0, 30)}`);
}
console.log('');
let rejected = 0;
for (const { q, vec } of offTopic) {
  const s = search(kb, vec, 1)[0].score;
  rejected += s < minScore;
  console.log(`${s < minScore ? 'PASS' : 'LEAK'}  ${s.toFixed(3)}  off-topic: ${q}`);
}
const n = relevant.length;
console.log(`\ntop-1 correct source: ${hit1}/${n}   in top-3: ${hit3}/${n}   above cutoff ${minScore}: ${kept}/${n}   off-topic rejected: ${rejected}/${offTopic.length}`);
process.exit(hit3 === n && rejected === offTopic.length ? 0 : 1);
