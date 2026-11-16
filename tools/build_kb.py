#!/usr/bin/env python3
"""Build the medical-book knowledge index that the app downloads for cited answers.

For each PDF it extracts text page by page, splits it into overlapping passages, embeds them with
Gemini, and writes ONE file (kb.json) the app can search on the phone with no server:

  { version, embeddingModel, dim, createdAt,
    sources: [{title, edition, publisher, url?, license?}],
    chunks:  [{s: sourceIndex, p: pageNumber (0 for web pages), h?: section heading, t: text}],
    vectors: base64(int8  [n * dim])   L2-normalised, then quantised per vector
    scales:  base64(float32 [n])       dequantise: value = int8 * scale }

Sources (use either or both)
  PDFs you are licensed to distribute:   python tools/build_kb.py books.json --out kb.json
  Openly licensed web pages (default):   python tools/build_kb.py --urls tools/kb_sources_open.json --out kb.json
Embedding runs on your machine: export GEMINI_API_KEY=... first; the key never ships in the index.

books.json (you must hold the rights to distribute these books to your users):
  [{"file": "books/fitzpatrick.pdf", "title": "Fitzpatrick's Dermatology", "edition": "9th ed.", "publisher": "McGraw-Hill"}, ...]

Upload kb.json to Google Drive (or a private Supabase Storage bucket) and put its link in .env as
EXPO_PUBLIC_KB_DOWNLOAD_URL. Printed at the end: the sha256 to pin in EXPO_PUBLIC_KB_SHA256.
"""
import argparse
import base64
import hashlib
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

MODEL = "gemini-embedding-001"
DIM = 768  # overridable with --dim (smaller = faster to search and to download)
CHUNK_CHARS = 900
OVERLAP_CHARS = 150
MIN_CHARS = 120
MAX_CHUNKS_PER_ARTICLE = 12  # per article: the abstract plus the most clinically useful sections
BATCH = 10  # small batches ride out the free tier per-minute token limit


def clean(text: str) -> str:
    text = text.replace("\x00", " ")
    text = re.sub(r"-\n(?=[a-z])", "", text)  # re-join words hyphenated at line ends
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{2,}", "\n\n", text)
    return text.strip()


def split_page(text: str):
    """Greedy paragraph packing with a character overlap, so a passage never starts mid-sentence."""
    paras = [p.replace("\n", " ").strip() for p in re.split(r"\n\n+", text) if p.strip()]
    chunks, cur = [], ""
    for para in paras:
        if len(cur) + len(para) + 1 <= CHUNK_CHARS:
            cur = f"{cur} {para}".strip()
            continue
        if cur:
            chunks.append(cur)
        # a single over-long paragraph is cut at sentence boundaries
        while len(para) > CHUNK_CHARS:
            cut = para.rfind(". ", 0, CHUNK_CHARS)
            cut = cut + 1 if cut > CHUNK_CHARS // 2 else CHUNK_CHARS
            chunks.append(para[:cut].strip())
            para = para[max(0, cut - OVERLAP_CHARS):].strip()
        tail = cur[-OVERLAP_CHARS:] if cur else ""
        cur = f"{tail[tail.find(' ') + 1:]} {para}".strip() if tail else para
    if cur:
        chunks.append(cur)
    return [c for c in chunks if len(c) >= MIN_CHARS]


def extract(book):
    from pypdf import PdfReader

    reader = PdfReader(book["file"])
    out = []
    for i, page in enumerate(reader.pages, start=1):
        text = clean(page.extract_text() or "")
        for passage in split_page(text):
            out.append((i, passage))
    return out


UA = "SkinClinResearch/1.0 (educational app; contact: zainalimooswi@gmail.com)"
MAIN_SELECTORS = {"medlineplus.gov": "#topic-summary"}  # everything else: <main>, then <article>


FETCH_CACHE = None  # directory for downloaded pages (set with --fetch-cache): makes reruns fast and resumable


def fetch(url, tries=3):
    cached = Path(FETCH_CACHE) / (hashlib.sha1(url.encode()).hexdigest() + ".txt") if FETCH_CACHE else None
    if cached and cached.exists():
        return cached.read_text(encoding="utf-8")
    text = _fetch(url, tries)
    if cached:
        cached.parent.mkdir(parents=True, exist_ok=True)
        cached.write_text(text, encoding="utf-8")
    return text


def _fetch(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8", errors="ignore")
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


def resolve_medlineplus(term):
    """NLM's official MedlinePlus web service: the best-matching health-topic page for a search term."""
    from xml.etree import ElementTree as ET

    q = urllib.parse.urlencode({"db": "healthTopics", "term": term, "retmax": 1})
    root = ET.fromstring(fetch(f"https://wsearch.nlm.nih.gov/ws/query?{q}"))
    doc = root.find(".//document")
    return doc.attrib["url"] if doc is not None else None


def extract_html(html, host):
    """Main text of a web page as [(heading, paragraph), ...]. Navigation, scripts and forms are dropped."""
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html, "lxml")
    page_title = re.split(r"\s+[|–-]\s+(?=[A-Z]{2,}|MedlinePlus|CDC|NIAMS)", (soup.title.get_text(" ", strip=True) if soup.title else ""))[0].strip()
    for t in soup(["script", "style", "nav", "aside", "footer", "form", "button", "noscript", "svg", "header"]):
        t.decompose()
    container = None
    for sel in [MAIN_SELECTORS.get(host), "main", "article", "body"]:
        if sel and (container := soup.select_one(sel)):
            break
    heading, out = "", []
    for el in container.find_all(["h1", "h2", "h3", "h4", "p", "li"]):
        text = re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip()
        if el.name in ("h1", "h2", "h3", "h4"):
            heading = text if el.name != "h1" else ""
        elif len(text) >= 40 and not (el.name == "li" and el.find_parent("li")):
            out.append((heading, text))
    h1 = soup.find("h1")
    return out, (h1.get_text(" ", strip=True) if h1 else page_title)


CLINICAL = re.compile(r"treat|therap|manag|diagnos|clinical|recommend|guideline|conclusion|summary|overview|presentation|symptom|prevent|first-line|approach", re.I)


def select_passages(sections, cap):
    """Keep at most `cap` passages: the abstract first, then those under clinical headings (treatment,
    management, diagnosis...), then the rest in order. The kept passages stay in reading order."""
    ranked = sorted(range(len(sections)), key=lambda i: (-(100 if (sections[i][0] or "").lower() == "abstract" else 10 if CLINICAL.search(sections[i][0] or "") else 0), i))
    return [sections[i] for i in sorted(ranked[:cap])]


def fetch_pmc_article(pmcid):
    """A peer-reviewed open-access article from Europe PMC as (meta, [(heading, paragraph), ...]).
    Only plain CC BY / CC0 articles are accepted (they allow commercial reuse with attribution)."""
    from xml.etree import ElementTree as ET

    xml = fetch(f"https://www.ebi.ac.uk/europepmc/webservices/rest/{pmcid}/fullTextXML")
    root = ET.fromstring(xml)
    XL = "{http://www.w3.org/1999/xlink}href"

    # The licence appears as an href, as <ali:license_ref>, or as plain text, depending on the journal:
    # read the whole permissions block. Accept only plain CC BY / CC0; ANY restrictive licence rejects the article.
    perms = root.find(".//article-meta//permissions")
    blob = " ".join(list(perms.itertext()) + [v for e in perms.iter() for v in e.attrib.values()]) if perms is not None else ""
    urls = sorted(set(re.findall(r"https?://creativecommons\.org/(?:licenses|publicdomain)/[\w.-]+/[\d.]*", blob)))
    allowed = [u for u in urls if re.search(r"/licenses/by/|/publicdomain/zero/", u)]
    if not urls or len(allowed) != len(urls):
        raise RuntimeError(f"licence is not plain CC BY ({', '.join(urls) or 'none found'})")
    href = allowed[0]

    def text_of(el):
        """Text of an element without citation markers (xref) and without table/figure content."""
        out = [el.text or ""]
        for child in el:
            if child.tag not in ("xref", "table-wrap", "fig", "supplementary-material", "disp-formula", "inline-formula"):
                out.append(text_of(child))
            out.append(child.tail or "")
        return re.sub(r"\s+", " ", "".join(out)).strip()

    paras = []
    abstract = root.find(".//front//abstract")
    if abstract is not None:
        for p in abstract.iter("p"):
            if len(t := text_of(p)) >= 40:
                paras.append(("Abstract", t))

    def walk(sec, heading):
        title = sec.find("title")
        h = text_of(title) if title is not None else heading
        for child in sec:
            if child.tag == "p" and len(t := text_of(child)) >= 40:
                paras.append((h, t))
            elif child.tag == "sec":
                walk(child, h)

    body = root.find(".//body")
    if body is not None:
        for child in body:
            if child.tag == "sec":
                walk(child, "")
            elif child.tag == "p" and len(t := text_of(child)) >= 40:
                paras.append(("", t))

    title_el = root.find(".//article-meta//article-title")
    title = text_of(title_el) if title_el is not None else pmcid
    journal_el = root.find(".//journal-meta//journal-title")
    year_el = root.find(".//article-meta//pub-date//year")
    surname_el = root.find(".//article-meta//contrib-group//contrib[@contrib-type='author']//surname")
    doi_el = root.find(".//article-meta//article-id[@pub-id-type='doi']")
    meta = {
        "title": title,
        "journal": text_of(journal_el) if journal_el is not None else "",
        "year": year_el.text if year_el is not None else "",
        "author": (surname_el.text if surname_el is not None else "") + " et al.",
        "doi": doi_el.text if doi_el is not None else "",
        "license": href,
        "url": f"https://pmc.ncbi.nlm.nih.gov/articles/{pmcid}/",
    }
    return meta, paras


def chunk_sections(paras):
    """Pack consecutive paragraphs of the same section into passages of about CHUNK_CHARS."""
    chunks, cur_h, cur = [], None, ""
    for h, text in paras:
        if cur and (h != cur_h or len(cur) + len(text) + 1 > CHUNK_CHARS):
            chunks.append((cur_h, cur))
            cur = ""
        cur_h = h
        cur = f"{cur} {text}".strip()
    if cur:
        chunks.append((cur_h, cur))
    return [(h, t) for h, t in chunks if len(t) >= MIN_CHARS]


def embed(client, texts, task_type, cache_path=None):
    from google.genai import types

    cache = json.loads(Path(cache_path).read_text()) if cache_path and Path(cache_path).exists() else {}
    key = lambda t: hashlib.sha1(f"{MODEL}|{DIM}|{task_type}|{t}".encode()).hexdigest()
    todo = [t for t in dict.fromkeys(texts) if key(t) not in cache]
    print(f"  {len(texts) - len(todo)} of {len(texts)} passages already embedded (cache)")
    for i in range(0, len(todo), BATCH):
        batch = todo[i:i + BATCH]
        for attempt in range(12):
            try:
                res = client.models.embed_content(
                    model=MODEL, contents=batch,
                    config=types.EmbedContentConfig(task_type=task_type, output_dimensionality=DIM),
                )
                for t, e in zip(batch, res.embeddings):
                    cache[key(t)] = e.values
                if cache_path:
                    Path(cache_path).write_text(json.dumps(cache))
                break
            except Exception as e:  # rate limits / transient errors
                wait = min(120, 2 ** attempt * 4)
                print(f"  embed retry in {wait}s ({type(e).__name__}: {str(e)[:80]})", file=sys.stderr)
                time.sleep(wait)
        else:
            sys.exit("Embedding failed repeatedly; check the API key and quota.")
        print(f"  embedded {min(i + BATCH, len(todo))}/{len(todo)}", flush=True)
    return np.asarray([cache[key(t)] for t in texts], dtype=np.float32)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("books", nargs="?", help="books.json describing the PDFs you are licensed to use")
    ap.add_argument("--urls", nargs="+", help="JSON list(s) of openly licensed sources: tools/kb_sources_open.json (public-health pages), tools/kb_sources_articles.json (CC BY articles)")
    ap.add_argument("--out", default="kb.json")
    ap.add_argument("--fetch-cache", help="directory to cache downloaded pages in (resume after interruptions)")
    ap.add_argument("--cache", help="embedding cache file (resume after interruptions / rate limits)")
    ap.add_argument("--dry-run", action="store_true", help="extract and chunk only; no embedding, no output file")
    ap.add_argument("--dim", type=int, default=768, help="embedding size: 768 (default), 512 or 256; smaller is faster and ~3x smaller")
    args = ap.parse_args()
    global DIM, FETCH_CACHE
    DIM = args.dim
    FETCH_CACHE = args.fetch_cache

    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not key and not args.dry_run:
        sys.exit("Set GEMINI_API_KEY (embedding runs on your machine).")
    client = None
    if key:
        from google import genai

        client = genai.Client(api_key=key)

    if not args.books and not args.urls:
        ap.error("give books.json and/or --urls sources.json")
    sources, chunks, texts = [], [], []

    if args.books:
        books = json.loads(Path(args.books).read_text())
        base = Path(args.books).resolve().parent
        for book in books:
            book["file"] = str((base / book["file"]).resolve())
            print(f"reading {book['title']} …")
            passages = extract(book)
            if not passages:
                sys.exit(f"No text found in {book['file']}. Scanned PDFs need OCR first.")
            si = len(sources)
            sources.append({k: book.get(k, "") for k in ("title", "edition", "publisher")})
            for page, text in passages:
                chunks.append({"s": si, "p": page, "t": text})
                texts.append(text)
            print(f"  {len(passages)} passages")

    if args.urls:
        entries = [e for f in args.urls for e in json.loads(Path(f).read_text())]
        ok = skipped = 0
        seen = set()
        for e in entries:
            try:
                if e.get("pmcid"):
                    url = f"https://pmc.ncbi.nlm.nih.gov/articles/{e['pmcid']}/"
                    if url in seen:
                        print(f"  dup  {url}")
                        continue
                    seen.add(url)
                    meta, paras = fetch_pmc_article(e["pmcid"])
                    sections = select_passages(chunk_sections(paras), MAX_CHUNKS_PER_ARTICLE)
                    h1 = meta["title"]
                    e = {**e, "publisher": f"{meta['journal']} ({meta['year']}), {meta['author']}", "license": f"{meta['license'].split('//')[-1]} (peer-reviewed article, doi:{meta['doi']})", "accessed": f"Peer-reviewed article, {meta['year']}"}
                else:
                    url = e.get("url") or resolve_medlineplus(e["medlineplus"])
                    if not url:
                        raise RuntimeError("no MedlinePlus topic found")
                    if url in seen:
                        print(f"  dup  {url}")
                        continue
                    seen.add(url)
                    host = urllib.parse.urlparse(url).netloc.removeprefix("www.")
                    paras, h1 = extract_html(fetch(url), host)
                    sections = chunk_sections(paras)
                if not sections:
                    raise RuntimeError("no usable text extracted")
            except Exception as ex:  # noqa: BLE001
                skipped += 1
                print(f"  SKIP {e.get('pmcid') or e.get('url') or e.get('medlineplus')}: {str(ex)[:110]}")
                continue
            title = e.get("title") or h1 or url
            si = len(sources)
            sources.append({"title": title, "edition": e.get("accessed", time.strftime("accessed %Y-%m-%d")), "publisher": e["publisher"], "url": url, "license": e["license"]})
            for h, t in sections:
                chunk = {"s": si, "p": 0, "t": t}
                if h:
                    chunk["h"] = h
                chunks.append(chunk)
                texts.append(f"{title}. {h}. {t}" if h else f"{title}. {t}")
            ok += 1
            print(f"  ok   {title[:60]:60} {len(sections):2d} passages  <- {url}")
            if not FETCH_CACHE or not (Path(FETCH_CACHE) / (hashlib.sha1(url.encode()).hexdigest() + '.txt')).exists():
                time.sleep(0.4)  # be polite to government servers
        print(f"web sources: {ok} ok, {skipped} skipped")

    if args.dry_run and os.environ.get("KB_SAMPLE"):
        import random

        random.seed(3)
        for i in random.sample(range(len(chunks)), min(8, len(chunks))):
            c = chunks[i]
            print(f"\n[{sources[c['s']]['title'][:40]} | {c.get('h', '-')}]\n  {texts[i][:330]}")
    if args.dry_run:
        print(f"\ndry run: {len(texts)} passages from {len(sources)} sources, ~{sum(len(t) for t in texts)/1e6:.2f} MB of text. Nothing embedded.")
        return
    print(f"embedding {len(texts)} passages with {MODEL} ({DIM} dims) …")
    vecs = embed(client, texts, "RETRIEVAL_DOCUMENT", args.cache)
    vecs /= np.linalg.norm(vecs, axis=1, keepdims=True) + 1e-12  # unit length: cosine = dot product
    scales = np.abs(vecs).max(axis=1) / 127.0
    q = np.round(vecs / scales[:, None]).astype(np.int8)

    kb = {
        "version": 1,
        "embeddingModel": MODEL,
        "dim": DIM,
        "createdAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "sources": sources,
        "chunks": chunks,
        "vectors": base64.b64encode(q.tobytes()).decode(),
        "scales": base64.b64encode(scales.astype(np.float32).tobytes()).decode(),
    }
    out = Path(args.out)
    out.write_text(json.dumps(kb, ensure_ascii=False, separators=(",", ":")))
    digest = hashlib.sha256(out.read_bytes()).hexdigest()
    print(f"\nwrote {out}  {out.stat().st_size / 1e6:.1f} MB, {len(chunks)} passages from {len(sources)} book(s)")
    print(f"sha256: {digest}\nPut it in .env as EXPO_PUBLIC_KB_SHA256 so the app rejects a tampered or truncated download.")


if __name__ == "__main__":
    main()
