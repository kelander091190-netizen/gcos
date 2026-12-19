#!/usr/bin/env python3
"""QA-lead INDEPENDENT D14 TSV integrity check (3.3). Read-only."""
import hashlib, os, sys

BR = "<BACKUP_ROOT>"
S = os.path.join(BR, "SOURCE_HASH_MANIFEST.tsv")
C = os.path.join(BR, "CURRENT_HASH_MANIFEST.tsv")


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def raw(p):
    return open(p, "rb").read()


def main():
    fails = []
    bs, bc = raw(S), raw(C)
    hs, hc = sha(S), sha(C)
    print(f"# SOURCE TSV: bytes={len(bs)} sha256={hs}")
    print(f"# CURRENT TSV: bytes={len(bc)} sha256={hc}")
    byte_identical = (bs == bc)
    print(f"# BYTE_IDENTICAL={'PASS' if byte_identical else 'FAIL'}")
    if not byte_identical:
        fails.append("TSV byte-identical FAIL")

    for name, hdr, b in [("SOURCE", "SOURCE", bs), ("CURRENT", "CURRENT", bc)]:
        txt = b.decode("utf-8")
        # normalize line endings
        lines = txt.replace("\r\n", "\n").split("\n")
        lines = [l for l in lines if l != ""]
        data = lines[1:]
        backtick = txt.count("`")
        pathset, dup, empty, badhash, badcols, badbytes = set(), 0, 0, 0, 0, 0
        for l in data:
            parts = l.split("\t")
            if len(parts) != 3:
                badcols += 1
                continue
            p, nb, h = parts[0], parts[1], parts[2]  # columns: relative_path, bytes, sha256
            if p in pathset:
                dup += 1
            pathset.add(p)
            if not p.strip():
                empty += 1
            if not nb.isdigit():
                badbytes += 1
            if len(h) != 64 or any(ch not in "0123456789abcdef" for ch in h):
                badhash += 1
        print(f"# {name}: header={lines[0]!r} data_lines={len(data)} distinct_paths={len(pathset)} "
              f"dup_paths={dup} empty_paths={empty} invalid_sha256={badhash} invalid_bytes={badbytes} bad_col_rows={badcols} literal_backticks={backtick}")
        for label, v in [("dup", dup), ("empty", empty), ("invalid_sha", badhash), ("invalid_bytes", badbytes), ("badcols", badcols), ("backtick", backtick)]:
            if v != 0:
                fails.append(f"{name} {label}={v}")

    print("QA_TSV_VERDICT:", "PASS" if not fails else "FAIL")
    for f in fails:
        print("  FAIL:", f)
    sys.exit(0 if not fails else 1)


if __name__ == "__main__":
    main()
