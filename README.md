# SkinClin AI

AI-assisted skin screening app (Expo SDK 58, React Native, TypeScript, Expo Router).
A product of Rizviz International Impex.

> Screening support only, not a medical diagnosis. Results must be reviewed by a licensed clinician.

## Run
```bash
npm install
cp .env.example .env      # fill in what you have; everything is optional
npx expo start -c         # Expo Go: works, but the AI model runs in DEMO mode (see below)
```
**Real on-device AI needs a development build** (ExecuTorch has native code that Expo Go does not include):
```bash
npx eas-cli login
npx eas-cli build --profile development --platform android   # cloud build, no Android Studio needed
# install the APK on your phone, then:
npx expo start --dev-client
```

## What is real and what is a placeholder
| Part | State |
|---|---|
| Accounts, scan history, sync (Supabase) | Real once you add your project (below). Without it: on-device demo mode |
| Skin model + Grad-CAM heatmap (EfficientFormerV2, ExecuTorch) | Code and export tool done and verified. **Needs your trained checkpoint**; until then results are labelled "Simulated result" |
| Assistant (Gemini via LangChain, textbook-grounded) | Real with a Gemini key. Textbook citations need your knowledge index |
| Medical library download | Real once you build and host the index |

## 1. Supabase (accounts + results sync)
1. Create a project, then run [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) in the SQL Editor.
2. Put the URL and **publishable** key in `.env` (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). Never the secret key.
3. Authentication → Email: turn **Confirm email** off while testing.

Only analysis results sync. Photos and chats never leave the phone.

## 2. The skin model
Python 3.12 is needed (ExecuTorch has no 3.14 wheels):
```bash
python3.12 -m venv .venv && . .venv/bin/activate
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install executorch timm numpy pillow
python tools/export_pte.py --checkpoint path/to/checkpoint_epoch0099_acc74.1129.pth \
       --quantize static --calib-dir path/to/~50-representative-skin-photos
```
It writes `assets/model/skinclin.pte` (the backbone, ~13 MB for S2 int8), `skinclin.head.json`
(classifier weights) and `skinclin.meta.json`, and verifies on its own: features vs PyTorch, logits,
the Grad-CAM vs real autograd Grad-CAM, and int8 vs fp32 agreement on your photos (it warns if int8
changes predictions: then use `--quantize none`, ~50 MB for S2, ~105 MB for L).
Class names/order come from `tools/labels_dermnet23.json`; they must match the training order.

**Why ExecuTorch, not ONNX Runtime:** `onnxruntime-react-native` (latest 1.24.3, and its upstream `main`)
still calls `getCatalystInstance()`, which does not exist in React Native 0.88's mandatory New
Architecture, so it cannot install its native bindings there. `react-native-executorch` targets it.
`react-native-worklets` is pinned to 0.13 by Expo SDK 58 while ExecuTorch 0.10.5 declares `<0.13`;
its newest pre-release only widens that range, with no native changes, so the mismatch is expected to be harmless.

**Explainability = Grad-CAM, computed exactly.** EfficientFormerV2 ends in average-pool → linear, so
Grad-CAM = ReLU(Σ W[k,c]·A_c): no gradients, one forward pass. The phone runs the backbone, then
`src/services/model/head.ts` applies the classifier and Grad-CAM (tested against PyTorch to 4e-8).
Integrated Gradients and LRP need many passes or custom backward rules; Chefer and rollout only
suit pure transformers.

The shipped `assets/model/skinclin.pte` is an **untrained placeholder** (so the app bundles).
The app ignores it unless `EXPO_PUBLIC_ALLOW_UNTRAINED_MODEL=1`.

## 3. The assistant
Set `EXPO_PUBLIC_GEMINI_API_KEY`. Pipeline (LangChain `RunnableSequence`, with an automatic
plain-fetch fallback if LangChain cannot run on a device): emergency check → retrieve textbook
passages → prompt → Gemini structured output → **code-level checks**: citations must point to
passages that were really retrieved, medicines are dropped unless a retrieved passage supports
them, doses are stripped. Emergencies and self-harm messages are answered locally, with no network
call. The user must consent once before anything is sent to Google (scan summary only, never photos).

## 4. The medical library (RAG)
**Built into the app:** `assets/knowledge/kb.kbj` ships inside the app, so the assistant cites real sources from the first
launch, offline, with no download, hosting or Drive needed. It contains clinical reviews and guidelines under plain CC BY
(PubMed Central) and U.S. public-domain health pages (MedlinePlus, NIAMS, CDC, NCI). Attribution and licences are in
[`knowledge/SOURCES.md`](knowledge/SOURCES.md). The importer verifies each article's licence and rejects anything that
isn't CC BY / CC0, so the library is safe for commercial use with attribution.

Rebuild or extend it (embedding runs on your machine; the cache resumes after rate limits):
```bash
export GEMINI_API_KEY=...
python tools/build_kb.py --urls tools/kb_sources_open.json --cache embed-cache.json --out kb.json
python tools/make_sources_md.py kb.json knowledge/SOURCES.md
cp kb.json knowledge/kb.json && cp kb.json assets/knowledge/kb.kbj      # then re-tune EXPO_PUBLIC_KB_MIN_SCORE
```
You can also add books you are **licensed to redistribute**: `python tools/build_kb.py books.json --urls ...`
(PDF mode, see the script header). Do not index copies of copyrighted books you have no licence for.

**Optional online updates:** host a newer `kb.json` and set **one** of in `.env`:
- `EXPO_PUBLIC_KB_STORAGE_PATH=knowledge/kb.json`: private Supabase Storage bucket, signed-in users only
  ([`0002_knowledge_bucket.sql`](supabase/migrations/0002_knowledge_bucket.sql)). Recommended.
- `EXPO_PUBLIC_KB_DOWNLOAD_URL=`: a direct or Google Drive file link ("anyone with the link" is not access control).

and pin it with `EXPO_PUBLIC_KB_SHA256`. Users then see "Download an updated library" in Profile → Medical library,
after an explicit confirmation; a failed update never breaks the built-in library.
`EXPO_PUBLIC_KB_MIN_SCORE` decides when a passage counts as relevant (`node tools/check_rag_web.mjs`); **re-tune it whenever the index changes.**

## 5. Gemini proxy (keeps the API key out of the app)
`supabase/functions/gemini-proxy` holds the real key as a Supabase secret and only serves signed-in users
(allow-listed models, size cap, per-user rate limit). Deploy once with the Supabase CLI:
```bash
supabase secrets set GEMINI_API_KEY=<key> --project-ref xmenzgnvseehsnfbligc
supabase functions deploy gemini-proxy --no-verify-jwt --project-ref xmenzgnvseehsnfbligc
```
then set `EXPO_PUBLIC_GEMINI_PROXY_URL=https://xmenzgnvseehsnfbligc.supabase.co/functions/v1/gemini-proxy`
and empty `EXPO_PUBLIC_GEMINI_API_KEY`. Tested offline with `tools/check_proxy.ts`.

## Checks you can run
```bash
npx tsc --noEmit && npx expo lint && npx expo-doctor
node tools/check_pipeline.mjs [fixtures]      # preprocessing, quality, heatmap text, out-of-distribution
node tools/check_rag.mjs kb.json queries.json # index parsing + search (book-style index)
node tools/check_rag_web.mjs kb.json queries.json # retrieval quality on the web-source index
# tools/check_proxy.ts: offline proxy + client test (bundle with esbuild, see file header)
tools/check_assistant.ts                      # live Gemini integration (bundle with esbuild, see file)
```

## Before a public release
- Move the Gemini key behind a proxy (`EXPO_PUBLIC_GEMINI_BASE_URL`) or restrict it in Google Cloud: anything in
  `EXPO_PUBLIC_*` can be read out of the app.
- Rotate keys that were shared in chat.
- Medical-device regulation (FDA/CE/DRAP, etc.) and privacy law (GDPR/HIPAA) apply to a diagnosis-support app: get review
  before marketing it as a clinical tool.

## Chat
ChatGPT-style: a history drawer (grouped Today / Yesterday / Previous 7 days / Earlier, with search, rename, delete), starter prompts,
a scan-link chip, copy / thumbs / regenerate on answers, and sources as tappable cards. Conversations stay on the device;
chats from older versions are converted into history automatically.

## Layout
```
src/app/            screens: sign-in, (main)/home|scan|assistant (no tab bar: Home's quick actions navigate), result/[id], history, profile, knowledge
src/components/chat chat UI: history drawer, messages, composer pieces
src/services/       analysis, model/ (ExecuTorch + head), llm/ (prompt, pipeline, Gemini), rag/ (index, store), cloud, images
src/store/          AppStore (session, scans, chats; local-first with background sync)
tools/              export_pte.py, skinnet.py, build_kb.py, gen_skin.py, marketing generators, check_* tests
supabase/           SQL migrations
```
