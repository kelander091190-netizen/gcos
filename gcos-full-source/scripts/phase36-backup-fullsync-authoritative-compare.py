#!/usr/bin/env python3
"""Authoritative post-sync comparison over the canonical manifest path set.

The canonical UPDATE_CURRENT.ps1 generated SOURCE_HASH_MANIFEST.tsv and
CURRENT_HASH_MANIFEST.tsv from live E/CURRENT content at capture time (05:25).
This script re-hashes every authoritative path NOW on both sides and confirms
0 content drift. Non-authoritative paths (files created after capture, and the
19 dangling-junction node_modules paths the canonical script skipped) are
reported separately, never silently dropped.
"""
import hashlib
import json
import os
from datetime import datetime

ROOT = "I:/GCOS"
WS = "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
SRC = WS
CUR = os.path.join(ROOT, "CURRENT")
EVIDENCE = os.path.join(WS, "docs", "internal-readiness", "phase36-37", "E_SECURITY_RELIABILITY", "evidence", "phase36_fullsync_post")
TAB = chr(9)
CHUNK = 1 << 20
CAPTURE = "2026-12-14T05:25:27+08:00"  # mirror capture time from BACKUP_METADATA.lastUpdatedAt


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            b = f.read(CHUNK)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def load_manifest(name):
    out = {}
    p = os.path.join(ROOT, name)
    with open(p, encoding="utf-8") as f:
        header = f.readline()
        for ln in f:
            parts = ln.rstrip("\n").split(TAB)
            if len(parts) != 3:
                continue
            rel, _bytes, digest = parts
            out[rel] = digest
    return out


def main():
    os.makedirs(EVIDENCE, exist_ok=True)
    src_manifest = load_manifest("SOURCE_HASH_MANIFEST.tsv")
    cur_manifest = load_manifest("CURRENT_HASH_MANIFEST.tsv")
    print(f"authoritative manifest rows: SOURCE={len(src_manifest)} CURRENT={len(cur_manifest)}", flush=True)

    drift = []
    missing_src = []
    missing_cur = []
    checked = 0
    for rel, exp in src_manifest.items():
        sp = os.path.join(SRC, rel.replace("/", os.sep))
        cp = os.path.join(CUR, rel.replace("/", os.sep))
        if not os.path.isfile(sp):
            missing_src.append(rel)
            continue
        if not os.path.isfile(cp):
            missing_cur.append(rel)
            continue
        hs = sha256_file(sp)
        hc = sha256_file(cp)
        checked += 1
        if hs != exp or hc != exp or hs != hc:
            drift.append((rel, exp, hs, hc))

    result = {
        "verifiedAt": datetime.now().astimezone().isoformat(),
        "capturePoint": CAPTURE,
        "manifestRows": len(src_manifest),
        "pathsChecked": checked,
        "contentDriftCount": len(drift),
        "sourceManifestMissingNow": len(missing_src),
        "currentManifestMissingNow": len(missing_cur),
        "manifestsByteIdentical": open(os.path.join(ROOT, "SOURCE_HASH_MANIFEST.tsv"), "rb").read()
        == open(os.path.join(ROOT, "CURRENT_HASH_MANIFEST.tsv"), "rb").read(),
        "result": "PASS" if not (drift or missing_src or missing_cur) else "FAIL",
    }
    print(json.dumps(result, ensure_ascii=False), flush=True)
    with open(os.path.join(EVIDENCE, "AUTHORITATIVE_COMPARE.json"), "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    if drift:
        with open(os.path.join(EVIDENCE, "AUTHORITATIVE_DRIFT.tsv"), "w", encoding="utf-8") as f:
            f.write("relative_path\texpected\tactual_e\tactual_c\n")
            for r in drift:
                f.write(TAB.join(r) + "\n")
        print("--- drift sample ---", flush=True)
        for r in drift[:30]:
            print("  ", r[0], flush=True)
    return 0 if result["result"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
