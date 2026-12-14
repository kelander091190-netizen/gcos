#!/usr/bin/env python3
"""Phase36 E-group: rollback the api.ts incremental sync.

Reason: team-lead corrected that apps/web/src/lib/w3/api.ts belongs to w3-lead
(Task #10, still in_progress), NOT frontend-lead #11. The file was treated as
stable in error and synced; this restores the exact pre-sync state so the honest
KEY_HASH = 43/44 + 1 in-flight W3 diff is preserved.

Restores from evidence/sync_pre/ (byte-for-byte):
  - CURRENT/apps/web/src/lib/w3/api.ts
  - SOURCE_HASH_MANIFEST.tsv, CURRENT_HASH_MANIFEST.tsv
  - KEY_HASH_VERIFICATION.tsv, BACKUP_METADATA.json, RESTORE_VERIFICATION.json
"""
import hashlib
import os
import sys

ROOT = "I:/GCOS"
PRE = "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/evidence/sync_pre"

PAIRS = [
    (f"{PRE}/CURRENT_api.ts", f"{ROOT}/CURRENT/apps/web/src/lib/w3/api.ts", "9a95519c9430472c5bb7400873f535c74b85b5e7a92f72dff80bc86494d2ee46"),
    (f"{PRE}/SOURCE_HASH_MANIFEST.tsv", f"{ROOT}/SOURCE_HASH_MANIFEST.tsv", "d2bf310210149170bee8ebe456a05dd00180d971e7d2a1cf0faee47116440390"),
    (f"{PRE}/CURRENT_HASH_MANIFEST.tsv", f"{ROOT}/CURRENT_HASH_MANIFEST.tsv", "d2bf310210149170bee8ebe456a05dd00180d971e7d2a1cf0faee47116440390"),
    (f"{PRE}/KEY_HASH_VERIFICATION.tsv", f"{ROOT}/KEY_HASH_VERIFICATION.tsv", "995eafed19da0b664338b615efbd9cca6738003941ad606b5a625d4d5c3e2cee"),
    (f"{PRE}/BACKUP_METADATA.json", f"{ROOT}/BACKUP_METADATA.json", "7e56d88b8e75c5f01abedee240a138aee17c645b8e9d0456cc6d357489a7d90a"),
    (f"{PRE}/RESTORE_VERIFICATION.json", f"{ROOT}/RESTORE_VERIFICATION.json", "f463017de492ae8fb3b9b2d4d226d503bf331d77ac245d748264649c94af9bc2"),
]


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def main():
    # Verify every source copy matches the archived SHA256 before restoring.
    for src, dst, expect in PAIRS:
        h = sha256(src)
        assert h == expect, f"PRE-SYNC COPY CORRUPT {src}: {h} != {expect}"
    print("[STEP1] all pre-sync copies verified against SYNC_PRE_SHA256.txt")

    # Atomic restore.
    for src, dst, expect in PAIRS:
        with open(src, "rb") as f:
            data = f.read()
        tmp = dst + ".phase36_tmp"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, dst)
        assert sha256(dst) == expect, f"RESTORE MISMATCH {dst}"
        print(f"[STEP2] restored {dst} sha={expect[:12]}...")

    print("PHA36_ROLLBACK_API_TS_SYNC_RESULT: PASS")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print(f"PHA36_ROLLBACK_API_TS_SYNC_RESULT: FAIL -> {e}", file=sys.stderr)
        sys.exit(1)
