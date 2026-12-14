#!/usr/bin/env python3
"""Independent post-sync E source vs CURRENT rescan, junction-aware.

Mirrors BACKUP_CONFIG.json exclusion rules and Get-ChildItem -Recurse behaviour
(PowerShell does NOT traverse junctions). Verifies 0 differences after the full
mirror sync. READ-ONLY.
"""
import fnmatch
import hashlib
import json
import os
import sys
from datetime import datetime

CONFIG = "I:/GCOS/BACKUP_CONFIG.json"
WS = "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
EVIDENCE = os.path.join(WS, "docs", "internal-readiness", "phase36-37", "E_SECURITY_RELIABILITY", "evidence", "phase36_fullsync_post")
CHUNK = 1 << 20


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            b = f.read(CHUNK)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def is_reparse(path):
    # Windows junctions / symlinked dirs: PowerShell Get-ChildItem -Recurse skips these.
    try:
        if os.path.isjunction(path) or os.path.islink(path):
            return True
    except Exception:
        pass
    return False


def main():
    cfg = json.load(open(CONFIG, encoding="utf-8"))
    src = cfg["sourceRoot"].replace("\\", "/")
    cur = os.path.join(cfg["backupRoot"].replace("\\", "/"), cfg["currentName"])
    dirs_exact = set(cfg["excludeDirsExact"])
    dirs_prefix = tuple(cfg["excludeDirsPrefix"])
    file_patterns = tuple(cfg["excludeFilesPatterns"])

    def excl_dir(name):
        return name in dirs_exact or any(name.startswith(p) for p in dirs_prefix)

    def excl_file(name):
        return any(fnmatch.fnmatch(name, p) for p in file_patterns)

    def scan(root):
        out = {}
        skipped = 0
        for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
            kept = []
            for d in dirnames:
                full = os.path.join(dirpath, d)
                if excl_dir(d) or is_reparse(full):
                    skipped += 1
                    continue
                kept.append(d)
            dirnames[:] = sorted(kept)
            for name in sorted(filenames):
                if excl_file(name):
                    continue
                fp = os.path.join(dirpath, name)
                if os.path.islink(fp):
                    continue
                rel = os.path.relpath(fp, root).replace("\\", "/")
                try:
                    out[rel] = (os.path.getsize(fp), sha256_file(fp))
                except OSError:
                    skipped += 1
        return out, skipped

    os.makedirs(EVIDENCE, exist_ok=True)
    print("scanning E source...", flush=True)
    e_map, e_skip = scan(src)
    print(f"E included: {len(e_map)} (skipped reparse/excluded dirs: {e_skip})", flush=True)
    print("scanning CURRENT...", flush=True)
    c_map, c_skip = scan(cur)
    print(f"CURRENT included: {len(c_map)} (skipped: {c_skip})", flush=True)

    modified, added, removed = [], [], []
    for rel in sorted(e_map):
        if rel not in c_map:
            added.append(rel)
        elif e_map[rel] != c_map[rel]:
            modified.append(rel)
    for rel in sorted(c_map):
        if rel not in e_map:
            removed.append(rel)

    print(json.dumps({
        "verifiedAt": datetime.now().astimezone().isoformat(),
        "eIncludedFiles": len(e_map),
        "cIncludedFiles": len(c_map),
        "modifiedCount": len(modified),
        "addedInECount": len(added),
        "removedInECount": len(removed),
        "totalDiffCount": len(modified) + len(added) + len(removed),
        "result": "PASS" if not (modified or added or removed) else "FAIL",
    }, ensure_ascii=False), flush=True)

    with open(os.path.join(EVIDENCE, "POST_RESCAN_DIFF.tsv"), "w", encoding="utf-8", newline="\n") as f:
        f.write("kind\trelative_path\te_bytes\tc_bytes\te_sha256\tc_sha256\n")
        for kind, rels in (("MODIFIED", modified), ("ADDED_IN_E", added), ("REMOVED_IN_E", removed)):
            for rel in rels:
                e = e_map.get(rel)
                c = c_map.get(rel)
                f.write("\t".join([kind, rel, str(e[0]) if e else "", str(c[0]) if c else "", e[1] if e else "", c[1] if c else ""]) + "\n")

    if modified or added or removed:
        print("--- first diffs ---", flush=True)
        for rel in (modified + added + removed)[:50]:
            print("  ", rel, flush=True)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
