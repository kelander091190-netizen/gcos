#!/usr/bin/env python3
"""QA-owned full authoritative-path post-capture drift scan (read-only, threaded)."""
from __future__ import annotations

import hashlib
import json
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

SRC = Path(r"E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127")
CUR = Path(r"I:\GCOS\CURRENT")
TSV = Path(r"I:\GCOS\SOURCE_HASH_MANIFEST.tsv")
OUT = SRC / "docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence/41_d14_postcapture_drift_independent.log"
OUT_JSON = OUT.with_suffix(".json")


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def check_one(row: tuple[str, int, str]) -> dict:
    rel, tsv_bytes, tsv_hash = row
    sp = SRC / rel.replace("/", "\\")
    cp = CUR / rel.replace("/", "\\")
    if not sp.is_file():
        return {"status": "MISSING_E", "relative_path": rel}
    if not cp.is_file():
        return {"status": "MISSING_CURRENT", "relative_path": rel}
    eh = sha256_file(sp); ch = sha256_file(cp)
    ok = eh == tsv_hash and ch == tsv_hash and eh == ch
    out = {
        "status": "OK" if ok else "DRIFT",
        "relative_path": rel, "tsv_bytes": tsv_bytes, "tsv_sha256": tsv_hash,
        "e_bytes": sp.stat().st_size, "e_sha256": eh,
        "c_bytes": cp.stat().st_size, "c_sha256": ch,
        "e_mtime": datetime.fromtimestamp(sp.stat().st_mtime).isoformat(),
    }
    return out


def main() -> int:
    rows = []
    with TSV.open("r", encoding="utf-8-sig") as f:
        header = f.readline().rstrip("\n")
        if header != "relative_path\tbytes\tsha256":
            raise RuntimeError(f"unexpected TSV header {header!r}")
        for line in f:
            if not line.strip():
                continue
            rel, nb, h = line.rstrip("\n").split("\t")
            rows.append((rel.replace("\\", "/"), int(nb), h))

    lines: list[str] = []
    def emit(s: str = "") -> None:
        lines.append(s)

    emit("#" * 79)
    emit("# GCOS F-QA D14 — full 58866 authoritative-path post-capture drift scan")
    emit(f"# UTC={datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}")
    emit("# SCRIPT=scripts/phase36-qa-d14-postcapture-drift.py (threaded, QA-owned)")
    emit("# METHOD: for each TSV path, recompute SHA-256 from E source and CURRENT; compare to TSV.")
    emit("# SCOPE: all 58866 authoritative paths; read-only; no security-lead conclusion reused.")
    emit("#" * 79)
    emit(f"# authoritative_rows={len(rows)}")

    results = []
    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(check_one, r): r for r in rows}
        for done, fut in enumerate(as_completed(futs), 1):
            results.append(fut.result())
            if done % 5000 == 0:
                print(f"progress={done}/{len(rows)}", file=sys.stderr, flush=True)

    ok_count = sum(r["status"] == "OK" for r in results)
    missing_e = [r["relative_path"] for r in results if r["status"] == "MISSING_E"]
    missing_c = [r["relative_path"] for r in results if r["status"] == "MISSING_CURRENT"]
    drift_rows = [r for r in results if r["status"] == "DRIFT"]
    emit(f"# CHECKED={len(results)} OK={ok_count} MISSING_E={len(missing_e)} MISSING_CURRENT={len(missing_c)} DRIFT_ROWS={len(drift_rows)}")
    for rel in missing_e[:50]:
        emit(f"# MISSING_E\t{rel}")
    for rel in missing_c[:50]:
        emit(f"# MISSING_CURRENT\t{rel}")
    emit("# relative_path\ttsv_bytes\ttsv_sha256\te_bytes\te_sha256\tc_bytes\tc_sha256\te_mtime")
    for r in sorted(drift_rows, key=lambda x: x["relative_path"]):
        emit(f"{r['relative_path']}\t{r['tsv_bytes']}\t{r['tsv_sha256']}\t{r['e_bytes']}\t{r['e_sha256']}\t{r['c_bytes']}\t{r['c_sha256']}\t{r['e_mtime']}")
    verdict = "PASS" if not drift_rows and not missing_e and not missing_c else "POSTCAPTURE_DRIFT_FOUND"
    emit(f"QA_D14_POSTCAPTURE_DRIFT_VERDICT: {verdict}")
    emit("# NOTE: this scans current E state after capture; 33-38 logs certified the 05:25:27+08:00 capture point.")
    emit("# EXIT_CODE=0" if verdict == "PASS" else "# EXIT_CODE=2")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    payload = {
        "utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "rows": len(rows), "ok": ok_count, "missing_e": missing_e, "missing_current": missing_c,
        "drift_count": len(drift_rows), "drift_rows": drift_rows, "verdict": verdict,
    }
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"rows={len(rows)} drift={len(drift_rows)} missing_e={len(missing_e)} missing_current={len(missing_c)} verdict={verdict}")
    print(f"log={OUT}")
    return 0 if verdict == "PASS" else 2


if __name__ == "__main__":
    sys.exit(main())
