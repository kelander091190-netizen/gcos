#!/usr/bin/env python3
"""READ-ONLY post-sync integrity check of regenerated backup TSVs."""
import hashlib
import os

ROOT = "<BACKUP_ROOT>"
TAB = chr(9)
BT = chr(96)  # backtick `

for name in [
    "SOURCE_HASH_MANIFEST.tsv",
    "CURRENT_HASH_MANIFEST.tsv",
    "KEY_HASH_VERIFICATION.tsv",
    "EXCLUSION_MANIFEST.tsv",
]:
    p = os.path.join(ROOT, name)
    with open(p, "rb") as f:
        data = f.read()
    text = data.decode("utf-8")
    lines = text.splitlines()
    backticks = data.count(BT.encode())
    fcounts = {}
    for ln in lines[1:]:
        n = ln.count(TAB) + 1
        fcounts[n] = fcounts.get(n, 0) + 1
    sha = hashlib.sha256(data).hexdigest()
    print(
        f"{name}: sha256={sha} bytes={len(data)} datalines={len(lines)-1} "
        f"literal_backtick={backticks} field_counts={fcounts}"
    )

# authority PHASE33 line check in SOURCE manifest
p = os.path.join(ROOT, "SOURCE_HASH_MANIFEST.tsv")
with open(p, encoding="utf-8") as f:
    hits = [ln for ln in f if "PHASE33_SOURCE_MANIFEST.sha256" in ln]
print("PHASE33 authority rows in SOURCE:", len(hits))
for h in hits:
    print("  ", repr(h))

# byte-identical check between SOURCE and CURRENT manifests
a = open(os.path.join(ROOT, "SOURCE_HASH_MANIFEST.tsv"), "rb").read()
b = open(os.path.join(ROOT, "CURRENT_HASH_MANIFEST.tsv"), "rb").read()
print("SOURCE vs CURRENT manifest byte-identical:", a == b)
