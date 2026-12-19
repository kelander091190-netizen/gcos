#!/usr/bin/env python3
"""QA-lead INDEPENDENT D14 key-file hash verification.

Recomputes SHA-256 of all 44 BACKUP_CONFIG.keyFiles from BOTH E: authority source
and <BACKUP_ROOT>/CURRENT, compares to each other AND to the values recorded in
KEY_HASH_VERIFICATION.tsv. Does NOT read any security-lead result. Read-only.
"""
import hashlib, json, os, sys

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
    print(f"# sourceRoot={source}")
    print(f"# currentRoot={current}")
    print(f"# keyFiles count={len(rels)}")
    print("# rel_path\tE_SOURCE_SHA256\tCURRENT_SHA256\tCOMPARE")

    recorded = {}
    raw = open(KEY_TSV, "r", encoding="utf-8", newline="").read()
    for ln in raw.replace("\r\n", "\n").split("\n"):
        if not ln:
            continue
        parts = ln.split("\t")
        if len(parts) == 4:
            recorded[parts[0]] = parts[1:]

    passed, fails = 0, []
    for rel in rels:
        win = rel.replace("/", "\\")
        sf, cf = os.path.join(source, win), os.path.join(current, win)
        if not os.path.isfile(sf):
            print(f"{rel}\tMISSING\t-\tSOURCE_MISSING")
            fails.append(f"SOURCE_MISSING {rel}"); continue
        if not os.path.isfile(cf):
            print(f"{rel}\t-\tMISSING\tCURRENT_MISSING")
            fails.append(f"CURRENT_MISSING {rel}"); continue
        hs, hc = sha256(sf), sha256(cf)
        rec = recorded.get(win)
        ok = (hs == hc) and rec is not None and rec[0] == hs and rec[1] == hc and rec[2] == "PASS"
        print(f"{rel}\t{hs}\t{hc}\t{'MATCH' if ok else 'FAIL'}")
        if ok:
            passed += 1
        else:
            fails.append(f"MISMATCH {rel}: E={hs} C={hc} TSV={rec}")

    print(f"QA_KEYHASH_RESULT: pass={passed}/{len(rels)} fail={len(fails)}")
    for f in fails:
        print("  FAIL:", f)
    print("QA_KEYHASH_VERDICT:", "PASS" if (passed == len(rels) and not fails) else "FAIL")
    sys.exit(0 if (passed == len(rels) and not fails) else 1)


if __name__ == "__main__":
    main()
