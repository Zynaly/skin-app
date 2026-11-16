#!/usr/bin/env python3
"""Write knowledge/SOURCES.md (attribution + licences) from a kb.json built by build_kb.py.
Usage: python tools/make_sources_md.py knowledge/kb.json knowledge/SOURCES.md"""
import collections
import hashlib
import json
import sys

kb_path, out_path = sys.argv[1], sys.argv[2]
kb = json.load(open(kb_path))
sha = hashlib.sha256(open(kb_path, "rb").read()).hexdigest()
articles = [s for s in kb["sources"] if "pmc.ncbi.nlm.nih.gov" in s.get("url", "")]
pages = [s for s in kb["sources"] if s not in articles]
per_source = collections.Counter(c["s"] for c in kb["chunks"])

lines = [
    "# Medical library: sources and licences", "",
    f"`kb.json`: {len(kb['chunks'])} passages from {len(kb['sources'])} sources ({len(articles)} peer-reviewed articles, {len(pages)} public-health pages), "
    f"built {kb['createdAt']} with `tools/build_kb.py --urls tools/kb_sources_open.json`.",
    f"Embedding model: {kb['embeddingModel']} ({kb['dim']} dimensions). SHA-256: `{sha}`", "",
    "## How the sources were chosen",
    "- **Public-health pages** (MedlinePlus, NIAMS, CDC, NCI) are U.S. government works in the public domain.",
    "- **Peer-reviewed articles** are clinical reviews, guidelines and consensus statements from PubMed Central, "
    "published under the **plain Creative Commons Attribution (CC BY)** licence, which allows reuse, including commercial reuse, with attribution. "
    "The importer checks the licence in each article's own XML and rejects anything that is not CC BY / CC0 (so CC BY-NC, -ND and -SA are excluded).",
    "- Excluded on purpose: StatPearls (non-commercial licence), MedlinePlus's A.D.A.M. encyclopedia (third-party licensed), NICE (restrictive terms), and any book PDFs without a licence to redistribute.",
    "- Only text is used (no figures, tables or images). Passages are shown to users with a link back to the original.", "",
    "Educational reference material, not medical advice. Re-run the builder to refresh it.", "",
]
if articles:
    lines += ["## Peer-reviewed articles (CC BY)", "", "Each article is © its authors, used under the licence shown. Changes: text was split into short passages for search.", ""]
    for s in sorted(articles, key=lambda s: s["title"].lower()):
        lines.append(f"- {s['title']}. *{s['publisher']}*. {s['license']}. <{s['url']}> ({per_source[kb['sources'].index(s)]} passages)")
    lines.append("")
by = collections.defaultdict(list)
for s in pages:
    by[(s["publisher"], s["license"])].append(s)
for (pub, lic), items in by.items():
    lines += [f"## {pub}", f"Licence: {lic}", ""] + [f"- [{s['title']}]({s['url']}) ({s['edition']})" for s in items] + [""]
open(out_path, "w").write("\n".join(lines))
print(f"wrote {out_path}: {len(articles)} articles, {len(pages)} pages")
