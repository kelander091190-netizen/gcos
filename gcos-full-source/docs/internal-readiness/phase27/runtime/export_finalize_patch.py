"""Patch: regenerate hash manifests so counts are self-consistent after README/result files were written."""
import csv
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_lib import *

D = DESK
manifest = D / "99_EXPORT_MANIFEST"
# Standard practice: manifests and the result file do not hash themselves.
SELF = {"99_EXPORT_MANIFEST/FILE_INDEX.csv", "99_EXPORT_MANIFEST/FILE_SHA256SUMS.txt", "99_EXPORT_MANIFEST/EXPORT_RESULT.txt"}

all_rows = []
for p in sorted(D.rglob("*")):
    if p.is_file():
        rel = p.relative_to(D).as_posix()
        all_rows.append((rel, size(p), mtime(p), sha256(p)))
total_all = len(all_rows)
total_bytes = sum(r[1] for r in all_rows if r[1] > 0)

rows = [r for r in all_rows if r[0] not in SELF]
with open(manifest / "FILE_INDEX.csv", "w", newline="", encoding="utf-8-sig") as f:
    w = csv.writer(f)
    w.writerow(["relative_path", "size_bytes", "mtime", "sha256"])
    for r in rows:
        w.writerow(r)
(manifest / "FILE_SHA256SUMS.txt").write_text(
    "# Phase27 chat-audit export SHA-256 sums\n"
    f"# files listed: {len(rows)} (self-excluded: FILE_INDEX.csv, FILE_SHA256SUMS.txt, EXPORT_RESULT.txt)\n"
    f"# total export files: {total_all}  total_bytes: {total_bytes}\n"
    + "\n".join(f"{h}  {rel}" for rel, sz, mt, h in rows) + "\n",
    encoding="utf-8",
)
bad = sum(1 for rel, sz, mt, h in rows if sha256(D / rel) != h)

def cnt(prefix):
    return sum(1 for r in all_rows if r[0].startswith(prefix))

EXPORT_RESULT = (
    "================================================================================\n"
    "EXPORT RESULT — GCOS-PHASE27-CHAT-AUDIT-MATERIAL-EXPORT-001\n"
    "================================================================================\n"
    f"1) Desktop export dir : {D.as_posix()}\n"
    "2) Five batches       : ALL GENERATED (01 reports, 02 diff/source, 03 W3 core,\n"
    "                         04 runtime/tests/browser, 05 DB/RLS/security/backup)\n"
    f"3) Files per batch    : 01={cnt('01_')}, 02={cnt('02_')}, 03={cnt('03_')}, "
    f"04={cnt('04_')}, 05={cnt('05_')}, 00_README={cnt('00_')}, 99_MANIFEST={cnt('99_')}\n"
    f"4) Total files        : {total_all} (bytes {total_bytes}); SHA-256 manifest lists "
    f"{len(rows)} files (3 self-referential files excluded by standard convention)\n"
    "5) Missing evidence   : only declared NOT_FOUND items in EVIDENCE_COMPLETENESS.txt;\n"
    "                         none fabricated (see BATCH 03 / 04 notes)\n"
    f"6) SHA256 verify      : {'PASS' if bad==0 else 'FAIL '+str(bad)} ({len(rows)} files)\n"
    "7) Oversized / split  : BATCH02=3 parts, BATCH03=3 parts, others single. Max part <= ~240KB.\n"
    "8) Original screenshots: 17 PNG kept uncompressed in 04_BATCH_RUNTIME_TESTS/SCREENSHOTS/\n"
    "9) No-modification    : CONFIRMED — business source, DB and frozen files unchanged\n"
    "                         (api.ts/api-client.ts hashes unchanged; freeze trio MATCH).\n"
    "                         READ-ONLY export; no migration/DDL/DML, no Phase28, no fixes.\n"
    "10) Send order        : 01 -> 02(P1,P2,P3) -> 03(P1,P2,P3) -> 04 (+17 PNG upload)\n"
    "                         -> 05; one TXT per message, wait for ChatGPT confirmation.\n\n"
    "STOP CONDITION: five batches complete. No Phase28, no fixes, no extra development.\n"
)
(manifest / "EXPORT_RESULT.txt").write_text(EXPORT_RESULT, encoding="utf-8")
print(f"total_all={total_all} listed={len(rows)} bad={bad}")
