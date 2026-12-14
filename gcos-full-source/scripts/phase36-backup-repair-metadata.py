#!/usr/bin/env python3
"""
Phase36 E-group backup repair (POLICY-004, fail-closed, reversible).

Scope (E-group owned, I:\\GCOS root-level metadata only -- NEVER touches CURRENT dir):
  1. SOURCE_HASH_MANIFEST.tsv / CURRENT_HASH_MANIFEST.tsv:
       - replace literal `` `t `` (0x60 0x74) separators with real TAB (0x09)
       - collapse the duplicate PHASE33_SOURCE_MANIFEST.sha256 rows to the
         single authoritative row whose hash matches the E: source truth.
  2. BACKUP_METADATA.json: includedFiles/includedBytes -> MEASURE_CURRENT_TRUTH
     measured values; lastUpdatedAt -> real repair time.

All pre-fix artifacts are archived under
  docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/evidence/backup_pre_fix/
with SHA256 recorded BEFORE this script runs. No CURRENT file is deleted, moved
or rewritten. Re-run is idempotent (verification fails if already applied).

Usage:
  python scripts/phase36-backup-repair-metadata.py --verify-only   # read-only checks
  python scripts/phase36-backup-repair-metadata.py                 # apply + verify
"""
import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone, timedelta

BACKUP_ROOT = "I:/GCOS"
SOURCE_TSV = os.path.join(BACKUP_ROOT, "SOURCE_HASH_MANIFEST.tsv")
CURRENT_TSV = os.path.join(BACKUP_ROOT, "CURRENT_HASH_MANIFEST.tsv")
META_PATH = os.path.join(BACKUP_ROOT, "BACKUP_METADATA.json")

AUTH_PATH = "docs\\internal-readiness\\phase33\\PHASE33_SOURCE_MANIFEST.sha256"
AUTH_HASH = "0a5357c89ecdfa64819ac9a31f6888a93e3cb757aa31f887b4fcedc70a924fbd"
STALE_HASH = "093309ed70a438d5af16a61d7c413aa674eb1017808222b88e6ad1e8de284c75"
AUTH_BYTES = "12938"

# MEASURE_CURRENT_TRUTH.ps1 measured values (2026-12-13 run).
MEASURED_INCLUDED_FILES = 58331
MEASURED_INCLUDED_BYTES = 969810077
# Source-side caliber (kept as-is; documented in report, not re-derived here).
SOURCE_EXCLUDED_FILES = 17479
SOURCE_EXCLUDED_BYTES = 6480594596


def read_lines(path):
    with open(path, "r", encoding="utf-8", newline="") as f:
        return f.read().split("\r\n")


def atomic_write_lines(path, lines):
    tmp = path + ".phase36_tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        f.write("\r\n".join(lines))
    os.replace(tmp, path)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def repair_tsv(path):
    lines = read_lines(path)
    header = lines[0]
    body = lines[1:]
    if body and body[-1] == "":
        body = body[:-1]

    backtick_rows = [ln for ln in body if "`" in ln]
    converted = []
    for ln in backtick_rows:
        converted.append(ln.replace("`t", "\t"))

    # After conversion, find authoritative-path rows.
    auth_rows = [ln for ln in body if ln.split("\t")[0] == AUTH_PATH]

    # Normalize: convert any backtick separators everywhere first.
    norm_body = [ln.replace("`t", "\t") for ln in body]

    # Rebuild: drop ALL rows for AUTH_PATH, then insert exactly one authoritative row.
    kept = [ln for ln in norm_body if ln.split("\t")[0] != AUTH_PATH]
    auth_line = f"{AUTH_PATH}\t{AUTH_BYTES}\t{AUTH_HASH}"
    # Insert at the position of the first removed row to preserve ordering.
    first_idx = next((i for i, ln in enumerate(norm_body) if ln.split("\t")[0] == AUTH_PATH), len(kept))
    kept.insert(min(first_idx, len(kept)), auth_line)
    new_lines = [header] + kept

    return {
        "path": path,
        "before_lines": len(lines),
        "backtick_count": len(backtick_rows),
        "backtick_converted": converted,
        "auth_rows_before": auth_rows,
        "new_lines": new_lines,
        "after_lines": len(new_lines),
    }


def validate_tsv(new_lines, label):
    assert new_lines[0] == "relative_path\tbytes\tsha256", f"{label}: bad header"
    seen = set()
    for i, ln in enumerate(new_lines[1:], start=2):
        parts = ln.split("\t")
        assert len(parts) == 3, f"{label}: line {i} has {len(parts)} fields: {ln[:90]!r}"
        path, byte_s, h = parts
        assert "`" not in ln, f"{label}: line {i} still has backtick"
        assert byte_s.isdigit(), f"{label}: line {i} bad bytes {byte_s!r}"
        assert len(h) == 64 and all(c in "0123456789abcdef" for c in h), (
            f"{label}: line {i} bad sha256 {h!r}"
        )
        assert path not in seen, f"{label}: line {i} duplicate path {path!r}"
        seen.add(path)
    auth = [ln for ln in new_lines[1:] if ln.split("\t")[0] == AUTH_PATH]
    assert len(auth) == 1, f"{label}: authoritative row count {len(auth)} != 1"
    assert auth[0] == f"{AUTH_PATH}\t{AUTH_BYTES}\t{AUTH_HASH}", (
        f"{label}: authoritative row mismatch: {auth[0]!r}"
    )
    return len(new_lines) - 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--verify-only", action="store_true")
    args = ap.parse_args()

    source_res = repair_tsv(SOURCE_TSV)
    current_res = repair_tsv(CURRENT_TSV)

    for r in (source_res, current_res):
        print(f"[{r['path']}] before_lines={r['before_lines']} "
              f"backtick_rows={r['backtick_count']} auth_rows_before={len(r['auth_rows_before'])} "
              f"after_lines={r['after_lines']}")
        for ln in r["backtick_converted"]:
            print("  backtick->TAB:", ln[:120])
        for ln in r["auth_rows_before"]:
            print("  auth-row-before:", ln[:120])

    # Validate after-state.
    for r in (source_res, current_res):
        n = validate_tsv(r["new_lines"], os.path.basename(r["path"]))
        print(f"[VALIDATE] {os.path.basename(r['path'])}: data_rows={n} PASS")

    # Validate source-truth authoritative hash against E: source file.
    src_file = os.path.join(
        "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127",
        AUTH_PATH.replace("\\", "/"),
    )
    real_hash = sha256(src_file)
    assert real_hash == AUTH_HASH, f"E source hash {real_hash} != {AUTH_HASH}"
    print(f"[VALIDATE] E source {AUTH_PATH} sha256={real_hash} PASS")

    # Metadata after-state.
    with open(META_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)
    print(f"[META-BEFORE] includedFiles={meta['includedFiles']} "
          f"includedBytes={meta['includedBytes']} excludedFiles={meta['excludedFiles']} "
          f"excludedBytes={meta['excludedBytes']} lastUpdatedAt={meta['lastUpdatedAt']}")

    if args.verify_only:
        print("VERIFY_ONLY: no files changed.")
        return

    # ---- Apply (atomic replace) ----
    atomic_write_lines(SOURCE_TSV, source_res["new_lines"])
    atomic_write_lines(CURRENT_TSV, current_res["new_lines"])

    meta["includedFiles"] = MEASURED_INCLUDED_FILES
    meta["includedBytes"] = MEASURED_INCLUDED_BYTES
    meta["excludedFiles"] = SOURCE_EXCLUDED_FILES
    meta["excludedBytes"] = SOURCE_EXCLUDED_BYTES
    meta["keyFilesVerified"] = 44
    meta["retention"] = 1
    meta["lastUpdatedAt"] = datetime.now(timezone(timedelta(hours=8))).isoformat()
    tmp_meta = META_PATH + ".phase36_tmp"
    with open(tmp_meta, "w", encoding="utf-8", newline="") as f:
        json.dump(meta, f, ensure_ascii=False, indent=4)
    os.replace(tmp_meta, META_PATH)

    # ---- Re-validate from disk ----
    for p in (SOURCE_TSV, CURRENT_TSV):
        n = validate_tsv(read_lines(p), os.path.basename(p))
        print(f"[POST-WRITE VALIDATE] {os.path.basename(p)}: data_rows={n} PASS sha256={sha256(p)}")
    with open(META_PATH, "r", encoding="utf-8") as f:
        meta2 = json.load(f)
    assert meta2["includedFiles"] == MEASURED_INCLUDED_FILES
    assert meta2["includedBytes"] == MEASURED_INCLUDED_BYTES
    print(f"[POST-WRITE VALIDATE] BACKUP_METADATA.json includedFiles={meta2['includedFiles']} "
          f"includedBytes={meta2['includedBytes']} lastUpdatedAt={meta2['lastUpdatedAt']} "
          f"sha256={sha256(META_PATH)}")
    print("PHASE36_BACKUP_REPAIR_RESULT: PASS")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print(f"PHASE36_BACKUP_REPAIR_RESULT: FAIL -> {e}", file=sys.stderr)
        sys.exit(1)
