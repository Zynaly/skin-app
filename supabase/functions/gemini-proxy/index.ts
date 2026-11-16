// Gemini proxy: the real API key lives here (a Supabase secret), never in the app.
//
// The app sends its Supabase access token where it would normally send an API key
// (header `x-goog-api-key`, or `Authorization: Bearer`). This function checks that token belongs to a
// signed-in user, allows only the two Gemini calls the app makes on allow-listed models, caps the
// body size, rate-limits per user, then forwards to Google with the secret key.
//
// Deploy (needs the Supabase CLI, once):
//   supabase secrets set GEMINI_API_KEY=<your key> --project-ref xmenzgnvseehsnfbligc
//   supabase functions deploy gemini-proxy --no-verify-jwt --project-ref xmenzgnvseehsnfbligc
// (--no-verify-jwt because the token may arrive in x-goog-api-key; it is verified below.)
// App .env:  EXPO_PUBLIC_GEMINI_PROXY_URL=https://xmenzgnvseehsnfbligc.supabase.co/functions/v1/gemini-proxy

export interface ProxyEnv {
  geminiKey: string;
  allowedModels: string[];
  maxBodyBytes: number;
  maxPerMinute: number;
  upstream: string;
}

export interface ProxyDeps {
  /** Resolve an access token to a user id, or `null` when it is invalid, expired or anonymous. */
  verifyUser(token: string): Promise<{ id: string } | null>;
  fetch: typeof fetch;
  now(): number;
}

const ROUTE = /^\/(?:gemini-proxy\/)?v1beta\/models\/([\w.-]+):(generateContent|embedContent)$/;
const hits = new Map<string, number[]>(); // per-user timestamps (per isolate: an approximate limit)

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export async function handle(req: Request, env: ProxyEnv, deps: ProxyDeps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });

  const url = new URL(req.url);
  const route = ROUTE.exec(url.pathname);
  if (!route) return json(404, { error: 'Unknown route' });
  const [, model, method] = route;
  if (!env.allowedModels.includes(model)) return json(403, { error: 'Model not allowed' });

  const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const token = req.headers.get('x-goog-api-key') || bearer;
  if (!token) return json(401, { error: 'Sign in to use the assistant' });
  const user = await deps.verifyUser(token);
  if (!user) return json(401, { error: 'Invalid or expired session' });

  const now = deps.now();
  const recent = (hits.get(user.id) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= env.maxPerMinute) return json(429, { error: 'Too many requests, slow down' });
  hits.set(user.id, [...recent, now]);

  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > env.maxBodyBytes) return json(413, { error: 'Request too large' });
  const body = await req.text();
  if (body.length > env.maxBodyBytes) return json(413, { error: 'Request too large' });

  const res = await deps.fetch(`${env.upstream}/v1beta/models/${model}:${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.geminiKey },
    body,
  });
  return new Response(await res.text(), { status: res.status, headers: { 'Content-Type': res.headers.get('content-type') ?? 'application/json' } });
}

// ───────────────────────── Deno entry point (not used by tests) ─────────────────────────
declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void } | undefined;

if (typeof Deno !== 'undefined') {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const env: ProxyEnv = {
    geminiKey: Deno.env.get('GEMINI_API_KEY') ?? '',
    allowedModels: (Deno.env.get('ALLOWED_MODELS') ?? 'gemini-2.5-flash,gemini-embedding-001').split(','),
    maxBodyBytes: Number(Deno.env.get('MAX_BODY_BYTES') ?? 64_000),
    maxPerMinute: Number(Deno.env.get('MAX_PER_MINUTE') ?? 20),
    upstream: 'https://generativelanguage.googleapis.com',
  };
  const deps: ProxyDeps = {
    now: () => Date.now(),
    fetch,
    // ask Supabase Auth: this also rejects revoked sessions and the anonymous (anon) key
    async verifyUser(token) {
      const r = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: anonKey } });
      if (!r.ok) return null;
      const u = await r.json();
      return u?.id ? { id: u.id as string } : null;
    },
  };
  Deno.serve((req) => handle(req, env, deps).catch(() => json(500, { error: 'Proxy error' })));
}
