#!/usr/bin/env python3
"""Phase36 E-group: independent re-verification of KEY_HASH_VERIFICATION.tsv.

Recomputes SHA256 of all BACKUP_CONFIG.json keyFiles from BOTH the E: authority
source and the <BACKUP_ROOT>\\CURRENT backup, compares to each other and to the values
recorded in KEY_HASH_VERIFICATION.tsv. Does not modify any backup artifact.
"""
import hashlib
import json
import os
import sys

BACKUP_ROOT = "<BACKUP_ROOT>"
CFG = os.path.join(BACKUP_ROOT, "BACKUP_CONFIG.json")
KEY_TSV = os.path.join(BACKUP_ROOT, "KEY_HASH_VERIFICATION.tsv")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    cfg = json.load(open(CFG, "r", encoding="utf-8"))
    source, current = cfg["sourceRoot"], os.path.join(cfg["backupRoot"], cfg["currentName"])
    rels = cfg["keyFiles"]
    assert len(rels) == 44, f"expected 44 keyFiles, got {len(rels)}"

    # Recorded values from TSV.
    recorded = {}
    with open(KEY_TSV, "r", encoding="utf-8", newline="") as f:
        lines = f.read().split("\r\n")
    for ln in lines[1:]:
        if not ln:
            continue
        parts = ln.split("\t")
        assert len(parts) == 4, f"bad KEY_HASH row: {ln[:100]!r}"
        recorded[parts[0]] = (parts[1], parts[2], parts[3])

    passed = 0
    fails = []
    for rel in rels:
        win = rel.replace("/", "\\")
        sf = os.path.join(source, win)
        cf = os.path.join(current, win)
        if not os.path.isfile(sf):
            fails.append(f"SOURCE MISSING {rel}")
            continue
        if not os.path.isfile(cf):
            fails.append(f"CURRENT MISSING {rel}")
            continue
        hs, hc = sha256(sf), sha256(cf)
        if hs != hc:
            fails.append(f"SOURCE/CURRENT MISMATCH {rel}: {hs} vs {hc}")
            continue
        rec = recorded.get(win)
        if rec is None:
            fails.append(f"NOT RECORDED IN TSV {rel}")
            continue
        if rec[0] != hs or rec[1] != hc or rec[2] != "PASS":
            fails.append(f"TSV VALUE STALE {rel}: recorded {rec} actual {hs}")
            continue
        passed += 1

    print(f"KEY_HASH recomputed: pass={passed}/44 fail={len(fails)}")
    for f in fails:
        print("  FAIL:", f)
    if fails or passed != 44:
        print("PHASE36_KEYHASH_VERIFY_RESULT: FAIL")
        sys.exit(1)
    print("PHASE36_KEYHASH_VERIFY_RESULT: PASS")


if __name__ == "__main__":
    main()
