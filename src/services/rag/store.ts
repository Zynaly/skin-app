// On-device medical knowledge base: download (only when the user asks), verify, load, search.
// The index (tools/build_kb.py) holds textbook passages + embeddings; nothing here sends the
// user's data anywhere except the single query embedding made by the assistant at question time.

import { Asset } from 'expo-asset';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';
import { embedQuery, geminiConfigured } from '../llm/models';
import type { Passage } from '../llm/prompt';
import { normalizeDownloadUrl, parseKb, search, type Kb } from './kbFormat';

const DOWNLOAD_URL = process.env.EXPO_PUBLIC_KB_DOWNLOAD_URL;
const EXPECTED_SHA256 = process.env.EXPO_PUBLIC_KB_SHA256?.trim().toLowerCase();
/** `bucket/path/kb.json` in a PRIVATE Supabase Storage bucket: preferred, needs a signed-in user. */
const STORAGE_PATH = process.env.EXPO_PUBLIC_KB_STORAGE_PATH;
const MIN_SCORE = Number(process.env.EXPO_PUBLIC_KB_MIN_SCORE ?? 0.65);

// The library that ships inside the app: works offline from the first launch, no download needed.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const bundledKb = require('../../../assets/knowledge/kb.kbj');

// The library is stored with the native file system, which browsers (the web preview) lack.
const SUPPORTED = Platform.OS !== 'web';
export const kbSourceConfigured = SUPPORTED && (Boolean(STORAGE_PATH && supabase) || Boolean(DOWNLOAD_URL));

export type KbState = 'not-configured' | 'not-downloaded' | 'downloading' | 'ready' | 'error';
export interface KbStatus {
  state: KbState;
  detail: string;
  /** 0..1 while downloading */
  progress?: number;
  sizeBytes?: number;
  passages?: number;
  books?: string[];
  /** `bundled` = shipped with the app; `downloaded` = a newer library the user installed. */
  source?: 'bundled' | 'downloaded';
}

let status: KbStatus = { state: kbSourceConfigured ? 'not-downloaded' : 'not-configured', detail: '' };
const listeners = new Set<() => void>();
const setStatus = (next: KbStatus) => {
  status = next;
  listeners.forEach((l) => l());
};
export const getKbStatus = () => status;
export function subscribeKbStatus(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function dir() {
  const d = new Directory(Paths.document, 'kb');
  if (!d.exists) d.create({ intermediates: true });
  return d;
}
const kbFile = () => new File(dir(), 'kb.json');

let loaded: Promise<Kb | null> | null = null;

function describe(kb: Kb, sizeBytes: number, source: 'bundled' | 'downloaded'): KbStatus {
  // many web pages: summarise by publisher; a few books: list them
  let books: string[];
  if (kb.sources.length > 8) {
    const byPublisher = new Map<string, number>();
    kb.sources.forEach((s) => byPublisher.set(s.publisher, (byPublisher.get(s.publisher) ?? 0) + 1));
    books = [...byPublisher].map(([publisher, n]) => `${publisher} · ${n} ${n === 1 ? 'page' : 'pages'}`);
  } else {
    books = kb.sources.map((s) => `${s.title} (${s.edition})`);
  }
  return { state: 'ready', detail: '', sizeBytes, passages: kb.chunks.length, books, source };
}

/** Load the library once: a downloaded update if there is one, otherwise the one bundled with the app. */
export function loadKb(): Promise<Kb | null> {
  loaded ??= (async () => {
    if (!SUPPORTED) return null;
    try {
      const f = kbFile();
      if (f.exists) {
        try {
          const kb = parseKb(await f.text());
          setStatus(describe(kb, f.size ?? 0, 'downloaded'));
          return kb;
        } catch {
          f.delete(); // a corrupt update would fail forever: fall back to the bundled library
        }
      }
      const asset = Asset.fromModule(bundledKb);
      await asset.downloadAsync();
      const file = new File(asset.localUri ?? asset.uri);
      const kb = parseKb(await file.text());
      setStatus(describe(kb, file.size ?? 0, 'bundled'));
      return kb;
    } catch (e) {
      setStatus({ state: 'error', detail: e instanceof Error ? e.message : 'The medical library could not be read.' });
      return null;
    }
  })();
  return loaded;
}

async function resolveUrl(): Promise<string> {
  if (STORAGE_PATH && supabase) {
    const [bucket, ...rest] = STORAGE_PATH.split('/');
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(rest.join('/'), 300);
    if (error || !data?.signedUrl) throw new Error('Could not get a secure download link. Please sign in and try again.');
    return data.signedUrl;
  }
  if (!DOWNLOAD_URL) throw new Error('No knowledge base download link is configured.');
  return normalizeDownloadUrl(DOWNLOAD_URL);
}

/** Download and install the index. Call only after the user has agreed. */
export async function downloadKb(signal?: AbortSignal): Promise<void> {
  if (!SUPPORTED || status.state === 'downloading') return;
  const before = status; // the library that keeps working if the update fails
  setStatus({ state: 'downloading', detail: 'Starting…', progress: 0, source: before.source });
  const partial = new File(dir(), 'kb.partial.json');
  try {
    const url = await resolveUrl();
    const file = await File.downloadFileAsync(url, partial, {
      idempotent: true,
      signal,
      onProgress: ({ bytesWritten, totalBytes }) =>
        setStatus({ state: 'downloading', detail: `${(bytesWritten / 1e6).toFixed(1)} MB`, progress: totalBytes > 0 ? bytesWritten / totalBytes : undefined }),
    });

    if (EXPECTED_SHA256) {
      const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, await file.bytes());
      const actual = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      if (actual !== EXPECTED_SHA256) throw new Error('The downloaded file failed its integrity check. Please try again.');
    }
    const kb = parseKb(await file.text()); // validates structure; a Drive "confirm" HTML page fails here
    const final = kbFile();
    if (final.exists) final.delete();
    file.move(final);
    loaded = Promise.resolve(kb);
    setStatus(describe(kb, final.size ?? 0, 'downloaded'));
  } catch (e) {
    if (partial.exists) partial.delete();
    if (before.state === 'ready') setStatus(before); // keep using the current library
    else setStatus({ state: 'error', detail: e instanceof Error ? e.message : 'The download failed.' });
    if (!signal?.aborted) throw e;
  }
}

/** Remove a downloaded update; the app goes back to the library bundled with it. */
export async function deleteKb() {
  if (!SUPPORTED) return;
  const f = kbFile();
  if (f.exists) f.delete();
  loaded = null;
  await loadKb();
}

/** Textbook passages relevant to `query`, or `[]` (no index, nothing relevant, or the lookup failed). */
export async function retrievePassages(query: string): Promise<Passage[]> {
  if (!geminiConfigured) return [];
  const kb = await loadKb();
  if (!kb) return [];
  try {
    const hits = search(kb, await embedQuery(query, kb.dim), 4, MIN_SCORE);
    return hits.map((h, i) => ({
      n: i + 1,
      title: h.source.title,
      edition: h.source.edition,
      page: h.chunk.p,
      publisher: h.source.publisher,
      section: h.chunk.h,
      url: h.source.url,
      text: h.chunk.t.slice(0, 1100),
      score: h.score,
    }));
  } catch (e) {
    console.warn('Retrieval failed, answering without references:', e instanceof Error ? e.message : e);
    return [];
  }
}
