// Gemini access. LangChain (@langchain/google-genai) is the primary path; it is loaded lazily so a
// load failure on a device can never crash the app, and a plain-fetch implementation of the same
// calls is the fallback. Configuration comes from EXPO_PUBLIC_* variables (see .env.example).

import { z } from 'zod';

import { AnswerSchema, type RawAnswer } from './prompt';
import { answerPlain, emergencyAnswer, steps, type Deps, type Input, type State } from './pipeline';
import type { ChatMessage } from '../../types';

const KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
const MODEL = process.env.EXPO_PUBLIC_GEMINI_MODEL || 'gemini-2.5-flash';
const EMBED_MODEL = process.env.EXPO_PUBLIC_GEMINI_EMBED_MODEL || 'gemini-embedding-001';
// Point this at a proxy that holds the real key (recommended for release builds).
const BASE_URL = (process.env.EXPO_PUBLIC_GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');

// Release builds: a proxy (supabase/functions/gemini-proxy) holds the real key; the app authenticates
// with the signed-in user's Supabase access token instead of an API key.
const PROXY_URL = process.env.EXPO_PUBLIC_GEMINI_PROXY_URL?.replace(/\/$/, '');

// Gemini 2.5 Flash spends part of the output budget on hidden "thinking" tokens. That cut answers off
// mid-JSON on real phones, so thinking is switched off for it (other models ignore this).
const thinkingConfig = /^gemini-2\.5-flash/.test(MODEL) ? { thinkingBudget: 0 } : undefined;
const MAX_OUTPUT_TOKENS = 2048;
const RETRY_OUTPUT_TOKENS = 4096;

export const geminiConfigured = Boolean(KEY) || Boolean(PROXY_URL);

type TokenProvider = () => Promise<string | null>;
let accessToken: TokenProvider = async () => null;
/** Wired up by the app (src/services/assistant.ts) so this file stays free of native imports. */
export const setAccessTokenProvider = (p: TokenProvider) => {
  accessToken = p;
};

/** The "API key" and base URL to use: the real key directly, or the user's token via the proxy. */
async function credentials(): Promise<{ apiKey: string; baseUrl: string }> {
  if (PROXY_URL) {
    const token = await accessToken();
    if (!token) throw new AssistantError('Please sign in to use the assistant.');
    return { apiKey: token, baseUrl: PROXY_URL };
  }
  if (!KEY) throw new AssistantError('The assistant is not configured.');
  return { apiKey: KEY, baseUrl: BASE_URL };
}

const CUT_OFF = 'The answer was cut off. Please ask again, or rephrase the question.';

/** Safe to show to the user. */
export class AssistantError extends Error {}

function friendlyHttpError(status: number): AssistantError {
  if (status === 429) return new AssistantError('The assistant is busy right now. Please try again in a minute.');
  if (status === 400 || status === 401 || status === 403) return new AssistantError('The assistant is not set up correctly (API key rejected).');
  if (status >= 500) return new AssistantError('The assistant service is temporarily unavailable. Please try again.');
  return new AssistantError(`The assistant could not answer (error ${status}).`);
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The request reached (or failed to reach) Gemini: retrying through another client will not help. */
export const isApiError = (e: unknown) => e instanceof AssistantError || /\[\d{3} |\b(4\d\d|5\d\d)\b|fetch|network|timeout|offline|quota|api key|rate limit/i.test(messageOf(e));

function friendlyNetworkError(e: unknown): AssistantError {
  if (e instanceof AssistantError) return e;
  const msg = messageOf(e);
  if (!isApiError(e)) console.warn('Assistant error:', msg.slice(0, 200));
  if (/json parse|unexpected end of|unexpected token/i.test(msg)) return new AssistantError(CUT_OFF);
  if (/429|quota|rate/i.test(msg)) return friendlyHttpError(429);
  if (/\b(400|401|403)\b|api key/i.test(msg)) return friendlyHttpError(403);
  if (/\b5\d\d\b/.test(msg)) return friendlyHttpError(500);
  if (/network|fetch|timeout|offline|ENOTFOUND/i.test(msg)) return new AssistantError('Could not reach the assistant. Check your internet connection.');
  return new AssistantError('The assistant could not answer. Please try again.');
}

// ───────────────────────────── LangChain (lazy) ─────────────────────────────

interface LangChain {
  genai: typeof import('@langchain/google-genai');
  messages: typeof import('@langchain/core/messages');
  runnables: typeof import('@langchain/core/runnables');
}

let lc: LangChain | null | undefined;
/* eslint-disable @typescript-eslint/no-require-imports -- lazy require so a load failure cannot crash the app */
export function loadLangChain(): LangChain | null {
  if (lc !== undefined) return lc;
  try {
    lc = {
      genai: require('@langchain/google-genai'),
      messages: require('@langchain/core/messages'),
      runnables: require('@langchain/core/runnables'),
    };
  } catch (e) {
    console.warn('LangChain unavailable, using direct Gemini calls:', e instanceof Error ? e.message : e);
    lc = null;
  }
  return lc;
}
/* eslint-enable @typescript-eslint/no-require-imports */
export const langChainAvailable = () => loadLangChain() !== null;

/** Tests only: force the direct-fetch path. */
export const __setLangChainEnabled = (enabled: boolean) => {
  lc = enabled ? undefined : null;
};

// ───────────────────────────── direct REST fallback ─────────────────────────────

async function post(path: string, body: unknown): Promise<any> {
  const { apiKey, baseUrl } = await credentials();
  const res = await fetch(`${baseUrl}/v1beta/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw friendlyHttpError(res.status);
  const raw = await res.text();
  try {
    return JSON.parse(raw);
  } catch {
    throw new AssistantError('The assistant returned an unreadable response. Please try again.');
  }
}

const answerJsonSchema = (() => {
  const { $schema: _omit, ...schema } = z.toJSONSchema(AnswerSchema) as Record<string, unknown>;
  return schema;
})();

async function generateRest(system: string, user: string, maxOutputTokens = MAX_OUTPUT_TOKENS): Promise<RawAnswer> {
  const data = await post(`models/${MODEL}:generateContent`, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens,
      responseMimeType: 'application/json',
      responseJsonSchema: answerJsonSchema,
      ...(thinkingConfig ? { thinkingConfig } : {}),
    },
  });
  const candidate = data?.candidates?.[0];
  const text = candidate?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
  const truncated = candidate?.finishReason === 'MAX_TOKENS';

  if (text && !truncated) {
    try {
      return AnswerSchema.parse(JSON.parse(text));
    } catch {
      // fall through: treat unparseable output like a cut-off answer
    }
  }
  if (maxOutputTokens < RETRY_OUTPUT_TOKENS) return generateRest(system, user, RETRY_OUTPUT_TOKENS);
  throw new AssistantError(text ? CUT_OFF : 'The assistant did not return an answer. Please rephrase and try again.');
}

async function embedRest(text: string, dim: number): Promise<number[]> {
  const data = await post(`models/${EMBED_MODEL}:embedContent`, {
    content: { parts: [{ text }] },
    taskType: 'RETRIEVAL_QUERY',
    outputDimensionality: dim,
  });
  return data.embedding.values as number[];
}

// ───────────────────────────── public API ─────────────────────────────

/** A crash inside LangChain/the JS engine (as opposed to an API or network error). */
export const isRuntimeFailure = (e: unknown) =>
  e instanceof TypeError ||
  e instanceof ReferenceError ||
  /is not a function|is not a constructor|undefined is not|cannot read propert|is not defined|not supported|not implemented/i.test(e instanceof Error ? e.message : String(e));

/**
 * Run a LangChain call; if LangChain itself breaks at runtime on this device, switch to the
 * direct-fetch implementation for the rest of the session. API/network errors are not retried.
 */
export async function withFallback<T>(viaLangChain: (l: LangChain) => Promise<T>, viaFetch: () => Promise<T>): Promise<T> {
  const l = loadLangChain();
  if (l) {
    try {
      return await viaLangChain(l);
    } catch (e) {
      if (isApiError(e)) throw friendlyNetworkError(e);
      // Not an API problem: either LangChain is broken on this device (stop using it) or the
      // model's structured output could not be parsed (retry once through plain JSON mode).
      console.warn('LangChain call failed, retrying with direct Gemini call:', messageOf(e).slice(0, 160));
      if (isRuntimeFailure(e)) lc = null;
    }
  }
  try {
    return await viaFetch();
  } catch (e) {
    throw friendlyNetworkError(e);
  }
}

export async function generate(system: string, user: string): Promise<RawAnswer> {
  if (!geminiConfigured) throw new AssistantError('The assistant is not configured.');
  const { apiKey, baseUrl } = await credentials();
  return withFallback(
    async (l) => {
      const model = new l.genai.ChatGoogleGenerativeAI({
        model: MODEL,
        apiKey,
        baseUrl,
        temperature: 0.2,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        maxRetries: 1,
        ...(thinkingConfig ? { thinkingConfig } : {}),
      });
      const out = await model.withStructuredOutput(AnswerSchema, { name: 'skin_answer' }).invoke([new l.messages.SystemMessage(system), new l.messages.HumanMessage(user)]);
      return AnswerSchema.parse(out);
    },
    () => generateRest(system, user),
  );
}

export async function embedQuery(text: string, dim: number): Promise<number[]> {
  if (!geminiConfigured) throw new AssistantError('The assistant is not configured.');
  const { apiKey, baseUrl } = await credentials();
  return withFallback(
    (l) =>
      new l.genai.GoogleGenerativeAIEmbeddings({
        model: EMBED_MODEL,
        apiKey,
        baseUrl,
        taskType: 'RETRIEVAL_QUERY' as never,
        outputDimensionality: dim,
      }).embedQuery(text),
    () => embedRest(text, dim),
  );
}

/**
 * Run the assistant pipeline. With LangChain available the four steps are composed into a
 * RunnableSequence (retrieve → prompt → model → finalize); otherwise they run as plain functions.
 * Both use the same step functions, so the answers are identical.
 */
export async function runAssistant(deps: Deps, input: Input): Promise<Omit<ChatMessage, 'id' | 'role' | 'createdAt'>> {
  const emergency = emergencyAnswer(input.question);
  if (emergency) return emergency;

  const l = loadLangChain();
  if (l) {
    try {
      const { RunnableLambda, RunnableSequence } = l.runnables;
      const chain = RunnableSequence.from([
        RunnableLambda.from((s: State) => steps.retrieve(deps, s)),
        RunnableLambda.from((s: State) => steps.prompt(s)),
        RunnableLambda.from((s: State) => steps.model(deps, s)),
        RunnableLambda.from((s: State) => steps.finalize(s)),
      ]);
      return await chain.invoke({ ...input, passages: [] } satisfies State);
    } catch (e) {
      if (isApiError(e)) throw e;
      console.warn('LangChain chain failed, running the steps directly:', messageOf(e).slice(0, 160));
      if (isRuntimeFailure(e)) lc = null;
    }
  }
  return answerPlain(deps, input);
}
