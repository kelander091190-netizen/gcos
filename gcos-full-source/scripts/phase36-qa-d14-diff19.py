#!/usr/bin/env python3
"""QA-lead INDEPENDENT D14 diff-19 & five-count analysis (3.4 + 3.5).

Enumerates <BACKUP_ROOT>/CURRENT physical files applying BACKUP_CONFIG exclusion rules
(mirroring MEASURE_CURRENT_TRUTH.ps1), compares to SOURCE_HASH_MANIFEST TSV paths,
and reports the exact set difference (metadata 58885 vs manifest 58866 = 19).
Read-only. Does not read any security-lead conclusion file.
"""
import json, os, sys, fnmatch

BR = "<BACKUP_ROOT>"
CFG = os.path.join(BR, "BACKUP_CONFIG.json")
TSV = os.path.join(BR, "SOURCE_HASH_MANIFEST.tsv")
META = os.path.join(BR, "BACKUP_METADATA.json")


def exclusion_rel(rel, cfg):
    parts = rel.replace("\\", "/").split("/")
    for seg in parts[:-1]:
        if seg in cfg["excludeDirsExact"]:
            return f"DIR_EXACT:{seg}"
        for p in cfg["excludeDirsPrefix"]:
            if seg.startswith(p):
                return f"DIR_PREFIX:{p}"
    name = parts[-1]
    for pat in cfg["excludeFilesPatterns"]:
        if fnmatch.fnmatch(name, pat):
            return f"FILE_PATTERN:{pat}"
    return None


def main():
    cfg = json.load(open(CFG, "r", encoding="utf-8"))
    current = os.path.join(cfg["backupRoot"], cfg["currentName"])
    meta = json.load(open(META, "r", encoding="utf-8-sig"))

    # Count 1/2/3: physical files with/without exclusions
    total, inc, exc, inc_bytes, exc_bytes = 0, 0, 0, 0, 0
    inc_rels = {}
    exclude_detail = {}
    for root, dirs, files in os.walk(current, followlinks=False):
        for fn in files:
            fp = os.path.join(root, fn)
            rel = os.path.relpath(fp, current).replace("/", "\\")
            try:
                sz = os.path.getsize(fp)
            except OSError:
                continue
            total += 1
            rule = exclusion_rel(rel, cfg)
            if rule:
                exc += 1
                exc_bytes += sz
                exclude_detail[rule] = exclude_detail.get(rule, 0) + 1
            else:
                inc += 1
                inc_bytes += sz
                inc_rels[rel] = sz

    # Count 5: manifest TSV paths
    raw = open(TSV, "r", encoding="utf-8", newline="").read()
    lines = [l.split("\t") for l in raw.replace("\r\n", "\n").split("\n") if l.strip()]
    tsv_rows = lines[1:]
    tsv_paths = set(r[0] for r in tsv_rows)

    print(f"# COUNT1 CURRENT physical total files (os.walk, no followlinks) = {total}")
    print(f"# COUNT2 excluded files (BACKUP_CONFIG rules) = {exc}  excludedBytes={exc_bytes}")
    print(f"#   exclude breakdown: {json.dumps(exclude_detail, ensure_ascii=False)}")
    print(f"# COUNT3 included (backup scope) files = {inc}  includedBytes={inc_bytes}")
    print(f"# COUNT4 metadata includedFiles={meta['includedFiles']} includedBytes={meta['includedBytes']} "
          f"excludedFiles={meta['excludedFiles']} excludedBytes={meta['excludedBytes']} lastUpdatedAt={meta['lastUpdatedAt']}")
    print(f"# COUNT5 TSV data lines={len(tsv_rows)} distinct_paths={len(tsv_paths)}")

    # The 19: physically-included files not in TSV, and TSV paths not physically present
    in_current_not_tsv = sorted(set(inc_rels) - tsv_paths)
    in_tsv_not_current = sorted(tsv_paths - set(inc_rels))
    print(f"# DIFF current_included_minus_tsv = {len(in_current_not_tsv)}")
    print(f"# DIFF tsv_minus_current_included = {len(in_tsv_not_current)}")
    print("# --- current_included but NOT in TSV (candidate 19) ---")
    for rel in in_current_not_tsv:
        print(f"  CANDIDATE\t{rel}\tbytes={inc_rels[rel]}")
    print("# --- TSV but NOT physically in CURRENT included set ---")
    for rel in in_tsv_not_current[:50]:
        print(f"  TSV_ONLY\t{rel}")

    d1 = len(in_current_not_tsv)
    d2 = len(in_tsv_not_current)
    verdict = "PASS" if d1 == 19 and d2 == 0 else "REVIEW"
    print(f"QA_DIFF19_VERDICT: {verdict} (expected current-only=19, tsv-only=0; got {d1}/{d2})")
    sys.exit(0 if verdict == "PASS" else 0)  # informational; verdict drives report


if __name__ == "__main__":
    main()
