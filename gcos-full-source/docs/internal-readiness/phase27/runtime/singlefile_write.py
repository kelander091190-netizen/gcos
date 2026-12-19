"""STREAMING writer: merge all Phase27 materials into ONE desktop TXT.
Reads the manifest produced by singlefile_collect.py; writes incrementally (no full
in-memory concatenation). Embeds full text for TEXT files; indexes BINARY files.
Appends the total file index at the very end. READ-ONLY on sources.
"""
from __future__ import annotations
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

OUT = Path(__file__).resolve().parent
DESK = Path("<USER_HOME>/Desktop")
TXT = DESK / "GCOS_PHASE27_COMPLETE_AUDIT_20261211.txt"
SHOT_DIR = DESK / "GCOS_PHASE27_COMPLETE_AUDIT_20261211_SCREENSHOTS"

recs = json.loads((OUT / "singlefile_manifest.json").read_text(encoding="utf-8"))

SEP = "=" * 60
STAT = {"total": len(recs), "embedded": 0, "binary": 0, "not_readable": 0,
        "not_found": 0, "empty": 0}
errors = []
start_markers = 0
end_markers = 0

with open(TXT, "w", encoding="utf-8", newline="\n") as f:
    f.write(SEP + "\n")
    f.write("GCOS PHASE27 COMPLETE AUDIT MATERIAL — SINGLE FILE EXPORT\n")
    f.write("Task: GCOS-PHASE27-SINGLE-FILE-AUDIT-EXPORT-001\n")
    f.write(f"Generated: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n")
    f.write("Scope: workspace phase27 tree + W3/website source + pre-change backup +\n")
    f.write("       freeze files + cross-phase DB/security context. Recursive collection.\n")
    f.write("Rule: text embedded in FULL (md/json/log/source/sql/csv). PNG indexed only;\n")
    f.write("      originals kept in GCOS_PHASE27_COMPLETE_AUDIT_20261211_SCREENSHOTS/.\n")
    f.write(f"Total source files collected: {len(recs)}\n")
    f.write(SEP + "\n\n")

    for i, r in enumerate(recs, 1):
        p = Path(r["path"])
        # header
        f.write(SEP + "\n")
        f.write("GCOS PHASE27 COMPLETE AUDIT MATERIAL\n")
        f.write(SEP + "\n\n")
        f.write(f"SOURCE_FILE_INDEX: {i}/{len(recs)}\n")
        f.write(f"SOURCE_COLLECTION_GROUP: {','.join(r['groups'])}\n")
        f.write(f"SOURCE_FILE_PATH:\n{r['path']}\n\n")
        f.write(f"SOURCE_FILE_NAME:\n{r['name']}\n\n")
        f.write(f"SOURCE_FILE_TYPE:\n{r['ext']}\n\n")
        f.write(f"SOURCE_FILE_SIZE:\n{r['size']} bytes\n\n")
        f.write(f"SOURCE_FILE_SHA256:\n{r['sha256']}\n\n")
        f.write(f"SOURCE_LAST_MODIFIED:\n{r['mtime']}\n\n")

        if not p.exists():
            f.write("CONTENT_STATUS:\nNOT_FOUND\n\nCONTENT_BEGIN:\n\n[ NOT_FOUND ]\n\nCONTENT_END:\n\n")
            STAT["not_found"] += 1
            errors.append(f"NOT_FOUND: {r['path']}")
        elif r["kind"] == "BINARY":
            f.write("CONTENT_STATUS:\nBINARY_FILE_NOT_EMBEDDED\n\n")
            f.write("BINARY_INDEX:\n")
            f.write(f"  PATH: {r['path']}\n")
            f.write(f"  NAME: {r['name']}\n")
            f.write(f"  SIZE_BYTES: {r['size']}\n")
            f.write(f"  SHA256: {r['sha256']}\n")
            f.write(f"  RESOLUTION: {r.get('resolution','UNKNOWN')}\n")
            f.write("  ORIGINAL_KEPT: GCOS_PHASE27_COMPLETE_AUDIT_20261211_SCREENSHOTS/ (uncompressed)\n\n")
            f.write("CONTENT_BEGIN:\n\n[BINARY_FILE_NOT_EMBEDDED — PNG cannot be represented as text; original retained]\n\nCONTENT_END:\n\n")
            STAT["binary"] += 1
        else:
            try:
                data = p.read_bytes()
                if len(data) == 0:
                    status = "FULL"
                    STAT["empty"] += 1
                    text = "[ EMPTY FILE — 0 bytes, kept as-is ]"
                else:
                    status = "FULL"
                    STAT["embedded"] += 1
                    # preserve bytes: decode utf-8 with replacement for unusual encodings
                    text = data.decode("utf-8", errors="replace")
                # verify hash matches manifest (content integrity at write time)
                cur = hashlib.sha256(data).hexdigest()
                if cur != r["sha256"]:
                    errors.append(f"HASH_CHANGED_BETWEEN_COLLECT_AND_WRITE: {r['path']}")
                f.write(f"CONTENT_STATUS:\n{status}\n\n")
                f.write("CONTENT_BEGIN:\n\n")
                f.write(text)
                if not text.endswith("\n"):
                    f.write("\n")
                f.write("\nCONTENT_END:\n\n")
                start_markers += 1
            except Exception as e:
                STAT["not_readable"] += 1
                errors.append(f"NOT_READABLE: {r['path']} :: {e}")
                f.write("CONTENT_STATUS:\nNOT_READABLE\n\nCONTENT_BEGIN:\n\n")
                f.write(f"[ NOT_READABLE: {type(e).__name__}: {e} ]\n\nCONTENT_END:\n\n")

        f.write(SEP + "\n")
        f.write("END OF SOURCE FILE\n")
        f.write(SEP + "\n\n")
        if r["kind"] == "TEXT" or not p.exists():
            end_markers += 1

    # ---- total index at end ----
    f.write("\n\n" + SEP + "\n")
    f.write("GCOS PHASE27 — TOTAL FILE INDEX (appended at end of single TXT)\n")
    f.write(SEP + "\n\n")
    f.write(f"SOURCE_FILES_COLLECTED: {STAT['total']}\n")
    f.write(f"TEXT_FILES_EMBEDDED_FULL: {STAT['embedded']}\n")
    f.write(f"EMPTY_TEXT_FILES_KEPT: {STAT['empty']}\n")
    f.write(f"BINARY_FILES_INDEXED_NOT_EMBEDDED: {STAT['binary']}\n")
    f.write(f"NOT_READABLE: {STAT['not_readable']}\n")
    f.write(f"NOT_FOUND: {STAT['not_found']}\n\n")
    f.write("INDEX_TABLE (idx | group | type | bytes | sha256 | path):\n")
    for i, r in enumerate(recs, 1):
        f.write(f"{i:03d} | {','.join(r['groups'])} | {r['ext']} | {r['size']} | {r['sha256']} | {r['path']}\n")

    # duplicate / same-name-different-content analysis
    byhash = defaultdict(list)
    byname = defaultdict(list)
    for r in recs:
        byhash[r["sha256"]].append(r["path"])
        byname[r["name"]].append((r["path"], r["sha256"]))
    dup_hash = {h: ps for h, ps in byhash.items() if len(ps) > 1}
    same_name_diff = {n: v for n, v in byname.items() if len(set(s for _, s in v)) > 1}
    f.write(f"\nDUPLICATE_HASH_GROUPS: {len(dup_hash)}\n")
    for h, ps in sorted(dup_hash.items()):
        f.write(f"  HASH {h}:\n")
        for pth in ps:
            f.write(f"    - {pth}\n")
    f.write(f"\nSAME_NAME_DIFFERENT_CONTENT_GROUPS: {len(same_name_diff)}\n")
    for n, v in sorted(same_name_diff.items()):
        f.write(f"  NAME {n}: {len(v)} copies (different content — e.g. before/after, distinct routes)\n")
        for pth, _ in v:
            f.write(f"    - {pth}\n")

    f.write(f"\nERRORS_DURING_EXPORT: {len(errors)}\n")
    for e in errors:
        f.write(f"  - {e}\n")
    f.write("\nCONTENT_MARKERS: each of the %d source records below is delimited by one\n" % STAT["total"])
    f.write("  'CONTENT_BEGIN:' / 'CONTENT_END:' pair and one 'END OF SOURCE FILE' marker.\n")
    f.write("  (BINARY records use BINARY_FILE_NOT_EMBEDDED inside their CONTENT block.)\n")
    f.write("\n" + SEP + "\nEND OF COMPLETE AUDIT TXT\n" + SEP + "\n")

print("WROTE:", TXT)
print("SIZE:", TXT.stat().st_size)
print("STATS:", STAT)
print("MARKERS: start=", start_markers, " end=", end_markers)
print("ERRORS:", len(errors))
for e in errors[:20]:
    print("  ", e)
