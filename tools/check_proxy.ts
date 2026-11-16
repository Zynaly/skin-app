// Offline test of the Gemini proxy (supabase/functions/gemini-proxy) and of the client talking to it.
// A local HTTP server runs the real `handle` function in front of a FAKE Google upstream.
//   npx esbuild tools/check_proxy.ts --bundle --platform=node --format=esm --packages=external \
//     --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" \
//     --outfile=node_modules/.cache/check_proxy.mjs && node node_modules/.cache/check_proxy.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { handle, type ProxyDeps, type ProxyEnv } from '../supabase/functions/gemini-proxy/index';

const REAL_KEY = 'REAL-SECRET-GEMINI-KEY';
const USER_TOKEN = 'valid-user-token';
const upstreamCalls: { url: string; key: string | null; body: string }[] = [];

const ANSWER = { answer: 'Keep the skin moisturised.', bullets: ['Use an emollient'], medications: [], citations: [], urgent: false };
type Scenario = 'normal' | 'truncate-once' | 'always-truncate' | 'empty-body';
let scenario: Scenario = 'normal';
const fakeUpstream: typeof fetch = async (input, init) => {
  const body = String(init?.body ?? '');
  upstreamCalls.push({ url: String(input), key: new Headers(init?.headers).get('x-goog-api-key'), body });
  const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
  if (String(input).endsWith(':embedContent')) return json({ embedding: { values: Array.from({ length: 8 }, (_, i) => (i + 1) / 10) } });
  if (scenario === 'empty-body') return new Response('', { status: 200 });
  const parsed = JSON.parse(body);
  const cut = () => json({ candidates: [{ content: { role: 'model', parts: [{ text: '{"answer":"Keep the sk' }] }, finishReason: 'MAX_TOKENS' }] });
  if (scenario === 'always-truncate' || (scenario === 'truncate-once' && (parsed.generationConfig?.maxOutputTokens ?? 0) < 4096)) return cut();
  // LangChain structured output = function calling; the direct path uses JSON mode
  if (parsed.tools) return json({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'skin_answer', args: ANSWER } }] }, finishReason: 'STOP' }] });
  return json({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(ANSWER) }] }, finishReason: 'STOP' }] });
};

let clock = 1_000_000;
const deps: ProxyDeps = {
  fetch: fakeUpstream,
  now: () => clock,
  verifyUser: async (t) => (t === USER_TOKEN ? { id: 'user-1' } : t === 'other-user-token' ? { id: 'user-2' } : null),
};
const env: ProxyEnv = { geminiKey: REAL_KEY, allowedModels: ['gemini-2.5-flash', 'gemini-embedding-001'], maxBodyBytes: 2000, maxPerMinute: 5, upstream: 'https://upstream.test' };

const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const r = await handle(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }), env, deps);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(await r.text());
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/gemini-proxy`;

let failed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log('PASS ', name);
  } catch (e) {
    failed++;
    console.log('FAIL ', name, '\n      ', e instanceof Error ? e.message : e);
  }
}
const call = (path: string, init: RequestInit & { token?: string; bearer?: string } = {}) =>
  fetch(base + path, {
    method: init.method ?? 'POST',
    headers: { 'content-type': 'application/json', ...(init.token ? { 'x-goog-api-key': init.token } : {}), ...(init.bearer ? { authorization: `Bearer ${init.bearer}` } : {}) },
    body: init.method === 'GET' ? undefined : (init.body ?? '{"contents":[]}'),
  });
const GEN = '/v1beta/models/gemini-2.5-flash:generateContent';

// ── what an outsider can and cannot do ──
await test('no token → 401', async () => assert.equal((await call(GEN)).status, 401));
await test('invalid token → 401', async () => assert.equal((await call(GEN, { token: 'forged' })).status, 401));
await test('the anonymous/anon key is not a signed-in user → 401', async () => assert.equal((await call(GEN, { token: 'anon-key' })).status, 401));
await test('GET → 405', async () => assert.equal((await call(GEN, { method: 'GET', token: USER_TOKEN })).status, 405));
await test('non-allow-listed model (an expensive one) → 403', async () => assert.equal((await call('/v1beta/models/gemini-2.5-pro:generateContent', { token: USER_TOKEN })).status, 403));
await test('other Gemini endpoints (e.g. file upload, tuning) → 404', async () => {
  assert.equal((await call('/v1beta/files', { token: USER_TOKEN })).status, 404);
  assert.equal((await call('/v1beta/models/gemini-2.5-flash:streamGenerateContent', { token: USER_TOKEN })).status, 404);
});
await test('oversize body → 413', async () => assert.equal((await call(GEN, { token: USER_TOKEN, body: JSON.stringify({ x: 'a'.repeat(5000) }) })).status, 413));
const before = upstreamCalls.length;
await test('rejected requests never reached Google', () => assert.equal(upstreamCalls.length, before));

// ── a signed-in user ──
await test('valid user via x-goog-api-key → 200, forwarded with the REAL key', async () => {
  const r = await call(GEN, { token: USER_TOKEN, body: JSON.stringify({ contents: [{ parts: [{ text: 'hi' }] }] }) });
  assert.equal(r.status, 200);
  const last = upstreamCalls.at(-1)!;
  assert.equal(last.key, REAL_KEY);
  assert.equal(last.url, 'https://upstream.test/v1beta/models/gemini-2.5-flash:generateContent');
  assert.match(last.body, /"hi"/);
});
await test('valid user via Authorization: Bearer also works', async () => assert.equal((await call(GEN, { bearer: USER_TOKEN })).status, 200));
await test('the real key never appears in any response or is echoed', async () => {
  const r = await call(GEN, { token: USER_TOKEN });
  assert.ok(!(await r.text()).includes(REAL_KEY));
  assert.ok(![...r.headers.values()].some((v) => v.includes(REAL_KEY)));
});
await test('the user token is never sent to Google', () => assert.ok(upstreamCalls.every((c) => c.key === REAL_KEY)));
await test('rate limit: the 6th request in a minute → 429; another user is unaffected; window resets', async () => {
  clock += 120_000; // fresh window
  const codes: number[] = [];
  for (let i = 0; i < 6; i++) codes.push((await call(GEN, { token: USER_TOKEN })).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429]);
  assert.equal((await call(GEN, { token: 'other-user-token' })).status, 200);
  clock += 61_000;
  assert.equal((await call(GEN, { token: USER_TOKEN })).status, 200);
});

// ── the app's client through the proxy (both LangChain and direct-fetch paths) ──
process.env.EXPO_PUBLIC_GEMINI_PROXY_URL = base;
delete process.env.EXPO_PUBLIC_GEMINI_API_KEY;
const models = await import('../src/services/llm/models');
env.maxPerMinute = 1000;
env.maxBodyBytes = 64_000;

await test('client reports configured with only a proxy URL (no key in the app)', () => assert.equal(models.geminiConfigured, true));
await test('without a signed-in user the client refuses before any network call', async () => {
  models.setAccessTokenProvider(async () => null);
  const n = upstreamCalls.length;
  await assert.rejects(models.generate('s', 'u'), /sign in/i);
  assert.equal(upstreamCalls.length, n);
});
models.setAccessTokenProvider(async () => USER_TOKEN);
for (const useLangChain of [true, false]) {
  const label = useLangChain ? 'LangChain' : 'direct fetch';
  await test(`client generate() through the proxy (${label})`, async () => {
    models.__setLangChainEnabled(useLangChain);
    assert.equal(models.langChainAvailable(), useLangChain);
    const out = await models.generate('system', 'user question');
    assert.equal(out.answer, ANSWER.answer);
    assert.equal(upstreamCalls.at(-1)!.key, REAL_KEY);
  });
  await test(`client embedQuery() through the proxy (${label})`, async () => {
    models.__setLangChainEnabled(useLangChain);
    const v = await models.embedQuery('ringworm treatment', 8);
    assert.equal(v.length, 8);
    assert.equal(upstreamCalls.at(-1)!.key, REAL_KEY);
  });
}
models.__setLangChainEnabled(false);
await test('thinking is switched off and the output limit is generous (the on-device truncation bug)', async () => {
  scenario = 'normal';
  await models.generate('s', 'u');
  const cfg = JSON.parse(upstreamCalls.at(-1)!.body).generationConfig;
  assert.deepEqual(cfg.thinkingConfig, { thinkingBudget: 0 });
  assert.ok(cfg.maxOutputTokens >= 2048);
});
await test('a cut-off answer is retried once with a bigger budget and then succeeds', async () => {
  scenario = 'truncate-once';
  const n = upstreamCalls.length;
  const out = await models.generate('s', 'u');
  assert.equal(out.answer, ANSWER.answer);
  assert.equal(upstreamCalls.length - n, 2);
  assert.ok(JSON.parse(upstreamCalls.at(-1)!.body).generationConfig.maxOutputTokens >= 4096);
});
await test('an answer that stays cut off gives a friendly message, not a raw JSON error', async () => {
  scenario = 'always-truncate';
  await assert.rejects(models.generate('s', 'u'), (e: Error) => /cut off/i.test(e.message) && !/JSON/i.test(e.message));
});
await test('an empty response body gives a friendly message', async () => {
  scenario = 'empty-body';
  await assert.rejects(models.generate('s', 'u'), (e: Error) => /unreadable/i.test(e.message));
});
scenario = 'normal';
await test('an expired session surfaces a friendly message, not a crash', async () => {
  models.setAccessTokenProvider(async () => 'expired-token');
  models.__setLangChainEnabled(false);
  await assert.rejects(models.generate('s', 'u'), (e: Error) => /not set up correctly|API key rejected/i.test(e.message));
});

server.close();
console.log(failed ? `\n${failed} FAILED` : '\nall proxy checks passed');
process.exit(failed ? 1 : 0);
