#!/usr/bin/env python3
"""QA-lead INDEPENDENT D14 restore-sample verification (3.2).

Reads the 35 sample paths from RESTORE_VERIFICATION.tsv, for each:
  - verifies E source and <BACKUP_ROOT>/CURRENT file both exist;
  - recomputes SHA-256 of E source and CURRENT independently;
  - copies CURRENT file into QA's OWN fresh temp dir (simulated restore);
  - recomputes restored copy SHA-256;
  - checks all three hashes equal and match the recorded values.
Does NOT write to <BACKUP_ROOT>. Temp dir is created and removed by this script.
"""
import hashlib, json, os, shutil, sys, tempfile, time

BACKUP_ROOT = "<BACKUP_ROOT>"
CFG = os.path.join(BACKUP_ROOT, "BACKUP_CONFIG.json")
RESTORE_TSV = os.path.join(BACKUP_ROOT, "RESTORE_VERIFICATION.tsv")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    cfg = json.load(open(CFG, "r", encoding="utf-8"))
    source, current = cfg["sourceRoot"], os.path.join(cfg["backupRoot"], cfg["currentName"])
    raw = open(RESTORE_TSV, "r", encoding="utf-8", newline="").read()
    rows = [l.split("\t") for l in raw.replace("\r\n", "\n").split("\n") if l.strip()]
    header, data = rows[0], rows[1:]
    assert len(data) == 35, f"expected 35 samples, got {len(data)}"
    print(f"# E source={source}  CURRENT={current}")
    print(f"# sample_count={len(data)}  (read paths only from RESTORE_VERIFICATION.tsv, hashes recomputed by QA)")
    print("# relative_path\tE_SHA256\tCURRENT_SHA256\tRESTORED_SHA256\tVERDICT")

    tmp = tempfile.mkdtemp(prefix="GCOS_QA_D14_RESTORE_")
    print(f"# QA_TEMP_DIR={tmp}")
    passed, fails = 0, []
    try:
        for parts in data:
            win, rec_s, rec_c, rec_r, rec_res = parts[0], parts[1], parts[2], parts[3], parts[4]
            rel = win.replace("\\", "/")
            sf, cf = os.path.join(source, win), os.path.join(current, win)
            if not os.path.isfile(sf):
                print(f"{rel}\tSOURCE_MISSING\t-\t-\tFAIL"); fails.append(f"SOURCE_MISSING {rel}"); continue
            if not os.path.isfile(cf):
                print(f"{rel}\t-\tCURRENT_MISSING\t-\tFAIL"); fails.append(f"CURRENT_MISSING {rel}"); continue
            hs, hc = sha256(sf), sha256(cf)
            dst = os.path.join(tmp, win)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(cf, dst)
            hr = sha256(dst)
            ok = (hs == hc == hr) and (hs == rec_s) and (hc == rec_c) and (hr == rec_r) and (rec_res == "PASS")
            print(f"{rel}\t{hs}\t{hc}\t{hr}\t{'MATCH' if ok else 'FAIL'}")
            if ok:
                passed += 1
            else:
                fails.append(f"HASH_MISMATCH {rel}: E={hs} C={hc} restored={hr} recorded=({rec_s},{rec_c},{rec_r},{rec_res})")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        cleaned = not os.path.exists(tmp)
        print(f"# QA_TEMP_CLEANUP={'PASS' if cleaned else 'FAIL'} path={tmp}")

    print(f"QA_RESTORE_RESULT: pass={passed}/35 fail={len(fails)} temp_cleanup={'PASS' if cleaned else 'FAIL'}")
    for f in fails:
        print("  FAIL:", f)
    print("QA_RESTORE_VERDICT:", "PASS" if (passed == 35 and not fails and cleaned) else "FAIL")
    sys.exit(0 if (passed == 35 and not fails and cleaned) else 1)


if __name__ == "__main__":
    main()
