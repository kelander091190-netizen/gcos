#!/usr/bin/env python3
"""READ-ONLY independent verification of E source vs I:/GCOS/CURRENT.

Applies the exact exclusion rules from BACKUP_CONFIG.json. Streams file hashing
in chunks so large trees do not trigger MemoryError. Produces a per-file diff
TSV and a summary JSON under evidence/phase36_fullsync_pre/.
"""
import fnmatch
import hashlib
import json
import os
import sys
from pathlib import Path

CONFIG = Path(r"I:\GCOS\BACKUP_CONFIG.json")
WS = Path(r"E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127")
EVIDENCE = WS / "docs" / "internal-readiness" / "phase36-37" / "E_SECURITY_RELIABILITY" / "evidence" / "phase36_fullsync_pre"

CHUNK = 1 << 20


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            b = f.read(CHUNK)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def main() -> int:
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    src = Path(cfg["sourceRoot"])
    cur = Path(cfg["backupRoot"]) / cfg["currentName"]

    dirs_exact = set(cfg["excludeDirsExact"])
    dirs_prefix = tuple(cfg["excludeDirsPrefix"])
    file_patterns = tuple(cfg["excludeFilesPatterns"])

    def excluded_dir(name: str) -> bool:
        return name in dirs_exact or any(name.startswith(p) for p in dirs_prefix)

    def excluded_file(name: str) -> bool:
        return any(fnmatch.fnmatch(name, p) for p in file_patterns)

    def scan(root: Path):
        out = {}
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = sorted(d for d in dirnames if not excluded_dir(d))
            for name in sorted(filenames):
                if excluded_file(name):
                    continue
                fp = Path(dirpath) / name
                rel = fp.relative_to(root).as_posix()
                try:
                    size = fp.stat().st_size
                    digest = sha256_file(fp)
                except OSError as exc:
                    print(f"WARN skip {rel}: {exc}", file=sys.stderr)
                    continue
                out[rel] = (size, digest)
        return out

    print(f"scanning E source: {src}", flush=True)
    e_map = scan(src)
    print(f"E included files: {len(e_map)}", flush=True)
    print(f"scanning CURRENT: {cur}", flush=True)
    c_map = scan(cur)
    print(f"CURRENT included files: {len(c_map)}", flush=True)

    modified, added, removed = [], [], []
    for rel in sorted(e_map):
        if rel not in c_map:
            added.append(rel)
        elif e_map[rel] != c_map[rel]:
            modified.append(rel)
    for rel in sorted(c_map):
        if rel not in e_map:
            removed.append(rel)

    def is_docs(rel: str) -> bool:
        return rel.startswith("docs/")

    tsv = EVIDENCE / "E_VS_CURRENT_DIFF.tsv"
    with open(tsv, "w", encoding="utf-8", newline="\n") as f:
        f.write("kind\trelative_path\te_bytes\tc_bytes\te_sha256\tc_sha256\n")
        for kind, rels in (("MODIFIED", modified), ("ADDED_IN_E", added), ("REMOVED_IN_E", removed)):
            for rel in rels:
                e = e_map.get(rel)
                c = c_map.get(rel)
                f.write("\t".join([
                    kind, rel,
                    str(e[0]) if e else "", str(c[0]) if c else "",
                    e[1] if e else "", c[1] if c else "",
                ]) + "\n")

    summary = {
        "verifiedAt": __import__("datetime").datetime.now().astimezone().isoformat(),
        "sourceRoot": str(src),
        "currentPath": str(cur),
        "eIncludedFiles": len(e_map),
        "cIncludedFiles": len(c_map),
        "modifiedCount": len(modified),
        "addedInECount": len(added),
        "removedInECount": len(removed),
        "totalDiffCount": len(modified) + len(added) + len(removed),
        "modifiedNonDocs": sum(1 for r in modified if not is_docs(r)),
        "addedNonDocs": sum(1 for r in added if not is_docs(r)),
        "modifiedDocs": sum(1 for r in modified if is_docs(r)),
        "addedDocs": sum(1 for r in added if is_docs(r)),
        "diffTsv": str(tsv),
        "note": "Independent read-only SHA256 comparison using BACKUP_CONFIG.json exclusion rules. No files modified.",
    }
    summary_path = EVIDENCE / "E_VS_CURRENT_DIFF_SUMMARY.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: summary[k] for k in ("eIncludedFiles", "cIncludedFiles", "modifiedCount", "addedInECount", "removedInECount", "totalDiffCount", "modifiedNonDocs", "addedNonDocs")}, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
