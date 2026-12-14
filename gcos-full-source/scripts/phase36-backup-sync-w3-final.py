#!/usr/bin/env python3
"""Phase36 E-group: authorized one-time sync of 9 W3 final files E: -> I:\\GCOS\\CURRENT.

Scope EXACTLY the 9 files in C_W3/11_LINT_AND_API_STABILITY.md:50-61 (task-lead
authorized). Each: verify E source hash == authorized, copy E->CURRENT (NEVER
reverse), verify byte-identical; update single exact-path rows in SOURCE/CURRENT
TSV; update KEY_HASH rows for the 3 keyFiles among them. No other file touched.

Pre-sync evidence: evidence/w3_sync_pre/ (with W3_SYNC_PRE_SHA256.txt).
"""
import hashlib
import json
import os
import sys

ROOT = "I:/GCOS"
SRC_ROOT = "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"

# (relative path with '/', authorized sha256) — from C_W3/11 doc lines 50-61
FILES = [
    ("apps/web/src/lib/w3/api.ts", "bf399df3568aa078d04ff2365663d2e2001bb4db361624914a26b37f1a1624e1"),
    ("apps/web/src/lib/w3/render.tsx", "6fe2a446e3121e3557767af9f59daa0efc9ce14c8b21c64b9954a6951d472feb"),
    ("apps/web/src/lib/w3/session.ts", "5d07d73c25739452292456e2f214bd2468492be1c9f46d45aa3ca2b54ee33d8a"),
    ("apps/web/src/lib/w3/validate.ts", "da1ebf51c01d3f5be2c51631e208e50c01f59c8c66540884542945981373d1d5"),
    ("apps/web/src/components/w3/LeftPanels.tsx", "9eb1962eea60779e23a0a51d56f4ac5765a6aba7822c133a88630d52c0d7f9de"),
    ("apps/web/src/components/w3/TabOrderAudit.tsx", "c9a78f81885bb0c4149b926e070714ab18f20b92d1cf289eedc26087e013afd7"),
    ("apps/web/src/app/dashboard/website/templates/page.tsx", "1d45f5b0d4246a3335c7c874d75df6a711bfb005e61c008ab70c5f0eb20cf81d"),
    ("apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts", "edf655bbc7143f7ae04972148c935ea993cf96a02e4af670224fff33dac6b42b"),
    ("apps/web/src/lib/w3/__tests__/phase30-release-preview.test.ts", "7ef02d82dd3f71e506825febbcc534fa50944d2346be5ea1814bbf2d0226f157"),
]
SRC_TSV = os.path.join(ROOT, "SOURCE_HASH_MANIFEST.tsv")
CUR_TSV = os.path.join(ROOT, "CURRENT_HASH_MANIFEST.tsv")
KEY_TSV = os.path.join(ROOT, "KEY_HASH_VERIFICATION.tsv")


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def read_lines(p):
    with open(p, "r", encoding="utf-8", newline="") as f:
        lines = f.read().split("\r\n")
    if lines and lines[-1] == "":
        lines = lines[:-1]
    return lines


def atomic_write(p, lines):
    tmp = p + ".phase36_tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        f.write("\r\n".join(lines))
    os.replace(tmp, p)


def main():
    cfg = json.load(open(os.path.join(ROOT, "BACKUP_CONFIG.json"), encoding="utf-8"))
    keyfiles = set(k.replace("/", "\\") for k in cfg["keyFiles"])

    # Step 1: verify all E sources match authorized hashes.
    for rel, exp in FILES:
        sp = os.path.join(SRC_ROOT, rel)
        assert os.path.isfile(sp), f"SOURCE MISSING {rel}"
        hs = sha256(sp)
        assert hs == exp, f"SOURCE HASH MISMATCH {rel}: {hs} != {exp}"
    print(f"[STEP1] all {len(FILES)} E sources match authorized SHA256")

    # Step 2: copy E -> CURRENT, verify byte-identical.
    for rel, exp in FILES:
        sp = os.path.join(SRC_ROOT, rel)
        dp = os.path.join(ROOT, "CURRENT", rel)
        assert os.path.isfile(dp), f"CURRENT MISSING {rel}"
        with open(sp, "rb") as f:
            data = f.read()
        tmp = dp + ".phase36_tmp"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, dp)
        hc = sha256(dp)
        assert hc == exp, f"CURRENT COPY MISMATCH {rel}: {hc} != {exp}"
        print(f"[STEP2] synced {rel} bytes={len(data)} sha={exp[:12]} (byte-identical)")

    # Step 3: update exact-path rows in SOURCE + CURRENT TSV.
    for name, tsv in (("SOURCE", SRC_TSV), ("CURRENT", CUR_TSV)):
        lines = read_lines(tsv)
        for rel, exp in FILES:
            win = rel.replace("/", "\\")
            bs = str(os.path.getsize(os.path.join(SRC_ROOT, rel)))
            hits = [i for i, ln in enumerate(lines) if i >= 1 and ln.split("\t")[0] == win]
            assert len(hits) == 1, f"{name} TSV row count for {win} = {len(hits)} != 1"
            lines[hits[0]] = f"{win}\t{bs}\t{exp}"
        # integrity guards preserved.
        assert not any("`" in ln for ln in lines), f"{name} TSV has backtick"
        auth = [ln for ln in lines[1:] if ln.startswith("docs\\internal-readiness\\phase33\\PHASE33_SOURCE_MANIFEST.sha256\t")]
        assert len(auth) == 1, f"{name} authoritative manifest row count {len(auth)} != 1"
        atomic_write(tsv, lines)
        print(f"[STEP3] {name}_HASH_MANIFEST.tsv: updated {len(FILES)} exact rows")

    # Step 4: update KEY_HASH rows for keyFiles among the 9.
    lines = read_lines(KEY_TSV)
    updated = 0
    for rel, exp in FILES:
        win = rel.replace("/", "\\")
        if win not in keyfiles:
            continue
        hits = [i for i, ln in enumerate(lines) if i >= 1 and ln.split("\t")[0] == win]
        assert len(hits) == 1, f"KEY_HASH row count for {win} = {len(hits)} != 1"
        lines[hits[0]] = f"{win}\t{exp}\t{exp}\tPASS"
        updated += 1
        print(f"[STEP4] KEY_HASH updated: {win} -> {exp[:12]}")
    assert updated == 3, f"expected 3 keyFiles updated, got {updated}"
    atomic_write(KEY_TSV, lines)

    print("PHA36_SYNC_W3_FINAL_RESULT: PASS")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print(f"PHA36_SYNC_W3_FINAL_RESULT: FAIL -> {e}", file=sys.stderr)
        sys.exit(1)
