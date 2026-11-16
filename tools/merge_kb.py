#!/usr/bin/env python3
"""Merge knowledge indexes built with the SAME embedding model and dimension.
Usage: python tools/merge_kb.py a.json b.json [...] --out merged.json"""
import argparse
import base64
import json

ap = argparse.ArgumentParser()
ap.add_argument("inputs", nargs="+")
ap.add_argument("--out", required=True)
args = ap.parse_args()

kbs = [json.load(open(f)) for f in args.inputs]
first = kbs[0]
for k in kbs[1:]:
    if (k["embeddingModel"], k["dim"]) != (first["embeddingModel"], first["dim"]):
        raise SystemExit("Indexes use different embedding models/dimensions; rebuild them with the same settings.")

sources, chunks, vectors, scales = [], [], b"", b""
seen = set()
for k in kbs:
    offset = len(sources)
    keep = {i for i, s in enumerate(k["sources"]) if s.get("url", s["title"]) not in seen}  # drop sources already present
    remap = {}
    for i, s in enumerate(k["sources"]):
        if i in keep:
            remap[i] = len(sources)
            seen.add(s.get("url", s["title"]))
            sources.append(s)
    dim = k["dim"]
    vec = base64.b64decode(k["vectors"])
    sc = base64.b64decode(k["scales"])
    for ci, c in enumerate(k["chunks"]):
        if c["s"] in remap:
            chunks.append({**c, "s": remap[c["s"]]})
            vectors += vec[ci * dim:(ci + 1) * dim]
            scales += sc[ci * 4:(ci + 1) * 4]

out = {**first, "createdAt": max(k["createdAt"] for k in kbs), "sources": sources, "chunks": chunks,
       "vectors": base64.b64encode(vectors).decode(), "scales": base64.b64encode(scales).decode()}
json.dump(out, open(args.out, "w"), ensure_ascii=False, separators=(",", ":"))
print(f"merged {len(args.inputs)} indexes -> {len(chunks)} passages from {len(sources)} sources")
