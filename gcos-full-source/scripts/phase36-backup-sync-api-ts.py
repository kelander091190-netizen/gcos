#!/usr/bin/env python3
"""Phase36 E-group: safe incremental sync of ONE stabilized keyFile (api.ts).

After frontend-lead confirmed #11 complete and apps/web/src/lib/w3/api.ts stable,
sync E: authority source -> I:\\GCOS\\CURRENT (NEVER reverse), verify byte-identical
SHA256, then update the exact-path rows in SOURCE/CURRENT TSV and KEY_HASH TSV.

Targets ONLY the exact relative path "apps\\web\\src\\lib\\w3\\api.ts".
Snapshot rows (phase28/29/30 .../api.ts) are left untouched.

Pre-sync evidence: evidence/sync_pre/ (with SYNC_PRE_SHA256.txt).
"""
import hashlib
import os
import sys

REL = "apps\\web\\src\\lib\\w3\\api.ts"
EXPECTED_SHA = "aabd90cd9c3cc721335b4f0f76ec8e95e0e306705459b279f474959529db9316"
EXPECTED_BYTES = 28119

E_SRC = "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/apps/web/src/lib/w3/api.ts"
ROOT = "I:/GCOS"
C_CURR = os.path.join(ROOT, "CURRENT", REL.replace("\\", "/"))
SRC_TSV = os.path.join(ROOT, "SOURCE_HASH_MANIFEST.tsv")
CUR_TSV = os.path.join(ROOT, "CURRENT_HASH_MANIFEST.tsv")
KEY_TSV = os.path.join(ROOT, "KEY_HASH_VERIFICATION.tsv")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def read_lines(p):
    with open(p, "r", encoding="utf-8", newline="") as f:
        t = f.read()
    lines = t.split("\r\n")
    if lines and lines[-1] == "":
        lines = lines[:-1]
    return lines


def atomic_write_lines(p, lines):
    tmp = p + ".phase36_tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        f.write("\r\n".join(lines))
    os.replace(tmp, p)


def main():
    # Step 1: verify E source is stable and matches expected.
    hs = sha256(E_SRC)
    bs = os.path.getsize(E_SRC)
    assert hs == EXPECTED_SHA, f"E source hash {hs} != expected {EXPECTED_SHA}"
    assert bs == EXPECTED_BYTES, f"E source bytes {bs} != expected {EXPECTED_BYTES}"
    print(f"[STEP1] E source verified sha={hs} bytes={bs}")

    # Step 2: copy E -> CURRENT (NEVER reverse), verify byte-identical.
    with open(E_SRC, "rb") as sf:
        data = sf.read()
    tmp = C_CURR + ".phase36_tmp"
    with open(tmp, "wb") as cf:
        cf.write(data)
    os.replace(tmp, C_CURR)
    hc = sha256(C_CURR)
    bc = os.path.getsize(C_CURR)
    assert hc == hs == EXPECTED_SHA, f"CURRENT copy mismatch {hc}"
    assert bc == bs == EXPECTED_BYTES, f"CURRENT bytes mismatch {bc}"
    print(f"[STEP2] CURRENT synced+verified sha={hc} bytes={bc} (byte-identical)")

    # Step 3: update exact-path rows in each TSV.
    new_row = f"{REL}\t{EXPECTED_BYTES}\t{EXPECTED_SHA}"
    for name, p in (("SOURCE", SRC_TSV), ("CURRENT", CUR_TSV)):
        lines = read_lines(p)
        hits = [i for i, ln in enumerate(lines) if ln.split("\t")[0] == REL and i >= 1]
        assert len(hits) == 1, f"{name} TSV exact-path row count {len(hits)} != 1"
        lines[hits[0]] = new_row
        # Validate no backticks / single authoritative manifest row still holds.
        assert not any("`" in ln for ln in lines), f"{name} TSV has backtick after update"
        auth = [ln for ln in lines[1:] if ln.startswith("docs\\internal-readiness\\phase33\\PHASE33_SOURCE_MANIFEST.sha256\t")]
        assert len(auth) == 1, f"{name} authoritative manifest row count {len(auth)} != 1"
        atomic_write_lines(p, lines)
        print(f"[STEP3] {name}_HASH_MANIFEST.tsv row updated: {new_row}")

    # Step 4: update KEY_HASH exact-path row (source==backup==PASS).
    lines = read_lines(KEY_TSV)
    hits = [i for i, ln in enumerate(lines) if ln.split("\t")[0] == REL and i >= 1]
    assert len(hits) == 1, f"KEY_HASH exact-path row count {len(hits)} != 1"
    lines[hits[0]] = f"{REL}\t{EXPECTED_SHA}\t{EXPECTED_SHA}\tPASS"
    atomic_write_lines(KEY_TSV, lines)
    print(f"[STEP4] KEY_HASH row updated: {REL}\t{EXPECTED_SHA}\t{EXPECTED_SHA}\tPASS")

    print("PHA36_SYNC_API_TS_RESULT: PASS")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print(f"PHA36_SYNC_API_TS_RESULT: FAIL -> {e}", file=sys.stderr)
        sys.exit(1)
