#!/usr/bin/env python3
"""Phase38 R1.1 isolated restore drill.

Restores the fixed 35-file verification sample from an independent safety backup
into a NEW isolated directory and performs a three-way SHA-256 comparison:
source-at-backup-time, backup CURRENT, and newly restored copy.

The drill is read-only with respect to the backup and never deletes files.
"""

from __future__ import annotations

import csv
import hashlib
import json
import os
import shutil
import sys
from datetime import datetime, timezone, timedelta

BACKUP_ROOT = r"I:\GCOS_R1_1_SAFETY_20261219B"
BACKUP_MANIFEST = os.path.join(BACKUP_ROOT, "RESTORE_VERIFICATION.tsv")
SOURCE_ROOT = r"E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127"
RESTORE_TARGET = r"E:\AI智能\2026-11-27-22-41-29\GCOS_R1_1_RESTORE_DRILL_20261219B"
REPORT_JSON = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "restore_drill_result.json"
)
REPORT_TSV = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "restore_drill_result.tsv"
)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def normalize_rel(rel: str) -> str:
    return rel.replace("\\", os.sep)


def main() -> int:
    if os.path.exists(RESTORE_TARGET):
        raise SystemExit(f"restore target already exists; refusing to overwrite: {RESTORE_TARGET}")

    with open(BACKUP_MANIFEST, "r", encoding="utf-8-sig", newline="") as fh:
        rows = list(csv.DictReader(fh, delimiter="\t"))
    if not rows:
        raise SystemExit("empty restore verification manifest")

    os.makedirs(RESTORE_TARGET, exist_ok=True)
    report_rows = []
    total_bytes = 0
    pass_count = 0
    for row in rows:
        rel = row["relative_path"]
        backup_file = os.path.join(BACKUP_ROOT, "CURRENT", normalize_rel(rel))
        source_file = os.path.join(SOURCE_ROOT, normalize_rel(rel))
        restored_file = os.path.join(RESTORE_TARGET, normalize_rel(rel))
        os.makedirs(os.path.dirname(restored_file), exist_ok=True)
        shutil.copy2(backup_file, restored_file)

        source_sha = sha256_file(source_file) if os.path.isfile(source_file) else "MISSING"
        backup_sha = sha256_file(backup_file)
        restored_sha = sha256_file(restored_file)
        expected_sha = row["current_sha256"]
        size = os.path.getsize(restored_file)
        total_bytes += size
        ok = source_sha == expected_sha and backup_sha == expected_sha and restored_sha == expected_sha
        if ok:
            pass_count += 1
        report_rows.append(
            {
                "relative_path": rel,
                "size_bytes": size,
                "expected_sha256": expected_sha,
                "source_sha256": source_sha,
                "backup_sha256": backup_sha,
                "restored_sha256": restored_sha,
                "result": "PASS" if ok else "FAIL",
            }
        )

    result = "PASS" if pass_count == len(rows) else "FAIL"
    now = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
    summary = {
        "task": "GCOS-PHASE38-R1.1-AUTHORITATIVE-COMMERCE-CLOSURE-REMEDIATION-001",
        "executedAt": now,
        "restoreSource": os.path.join(BACKUP_ROOT, "CURRENT"),
        "restoreTarget": RESTORE_TARGET,
        "manifest": BACKUP_MANIFEST,
        "restoredFileCount": len(report_rows),
        "restoredBytes": total_bytes,
        "passCount": pass_count,
        "failCount": len(report_rows) - pass_count,
        "threeWaySha256": "PASS" if pass_count == len(report_rows) else "FAIL",
        "cleanup": "No files were deleted; isolated restore target retained as evidence.",
        "result": result,
        "files": report_rows,
    }
    with open(REPORT_JSON, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    fieldnames = list(report_rows[0].keys())
    with open(REPORT_TSV, "w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames, delimiter="\t")
        writer.writeheader()
        writer.writerows(report_rows)

    print(
        f"RESTORE_DRILL result={result} files={len(report_rows)} "
        f"bytes={total_bytes} pass={pass_count} fail={len(report_rows) - pass_count}"
    )
    print(f"RESTORE_DRILL_TARGET={RESTORE_TARGET}")
    print(f"RESTORE_DRILL_REPORT={REPORT_JSON}")
    return 0 if result == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
