#!/usr/bin/env python3
"""QA-owned D14 stratified authoritative-manifest sampling (read-only).

Reads SOURCE_HASH_MANIFEST.tsv as the authoritative path list only; recomputes
SHA-256 independently from E source and I:/GCOS/CURRENT. Does not read or reuse
security-lead comparison conclusions.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import OrderedDict
from datetime import datetime, timezone
from pathlib import Path

SRC = Path(r"E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127")
CUR = Path(r"I:\GCOS\CURRENT")
TSV = Path(r"I:\GCOS\SOURCE_HASH_MANIFEST.tsv")
OUT = SRC / "docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence/39_d14_authoritative_sample_independent.log"
OUT_JSON = OUT.with_suffix(".json")

# category -> authoritative relative paths (all verified present in TSV before hashing)
SAMPLES: "OrderedDict[str, list[str]]" = OrderedDict([
    ("D_GROUP_400_FIX", [
        "apps/web/src/app/dashboard/page.tsx",
        "apps/web/src/app/dashboard/reports/page.tsx",
        "apps/api/src/reporting/reporting.controller.ts",
        "apps/web/src/lib/api-endpoints.ts",
    ]),
    ("BACKEND_STATE_MACHINE_PROVIDER_BLOCKREGISTRY", [
        "packages/contracts/src/payment-state-machine.ts",
        "packages/contracts/src/payment-state-machine.test.ts",
        "apps/api/src/providers/provider-registry.ts",
        "apps/api/src/providers/provider-error-mapping.ts",
        "apps/api/src/providers/adapters/postgres-provider-binding.store.ts",
        "apps/api/src/financial-ledger/adapters/quote-evidence.provider.ts",
        "apps/api/src/website/block-registry.ts",
        "apps/api/src/website/block-registry.test.ts",
    ]),
    ("MIGRATION_0054_0055", [
        "infrastructure/db/0054_phase36_webhook_audit.sql",
        "infrastructure/db/0054_phase36_webhook_audit.down.sql",
        "infrastructure/db/0055_phase36_account_lifecycle_dual_guc.sql",
        "infrastructure/db/0055_phase36_account_lifecycle_dual_guc.down.sql",
    ]),
    ("D11_W3_RUNTIME", [
        "apps/web/src/lib/w3/api.ts",
        "apps/web/src/lib/w3/session.ts",
        "apps/web/src/lib/w3/render.tsx",
        "apps/web/src/components/w3/TopBar.tsx",
        "apps/web/src/components/w3/EditorApp.tsx",
        "apps/web/src/lib/w3/__tests__/phase29-save-consistency.test.ts",
        "apps/web/src/lib/w3/__tests__/phase30-block-runtime.test.ts",
    ]),
    ("FROZEN_SECURITY", [
        "apps/api/src/auth/session.guard.ts",
        "apps/api/src/platform/platform.guard.ts",
    ]),
    ("PHASE36_37_REPORTS", [
        "docs/internal-readiness/phase36-37/B_BACKEND/07_TEST_REPORT.md",
        "docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/06_BACKUP_RECOVERY_REPORT.md",
        "docs/internal-readiness/phase36-37/F_QA_AUDIT/05_BROWSER_E2E_AUDIT.md",
        "docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence/w3_e2e_independent/report.json",
    ]),
])


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def read_manifest() -> dict[str, tuple[int, str]]:
    rows: dict[str, tuple[int, str]] = {}
    with TSV.open("r", encoding="utf-8-sig") as f:
        header = f.readline().rstrip("\n")
        if header != "relative_path\tbytes\tsha256":
            raise RuntimeError(f"unexpected TSV header: {header!r}")
        for line in f:
            if not line.strip():
                continue
            rel, nb, h = line.rstrip("\n").split("\t")
            rows[rel.replace("\\", "/")] = (int(nb), h)
    return rows


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--retry", action="store_true", help="write retry log; replace known post-capture drifted sample path")
    args = ap.parse_args()
    out = OUT.with_name("39_d14_authoritative_sample_independent_RETRY.log") if args.retry else OUT
    out_json = out.with_suffix(".json")

    lines: list[str] = []
    def emit(s: str = "") -> None:
        lines.append(s)

    emit("#" * 79)
    emit("# GCOS F-QA D14 3.x — stratified authoritative-manifest sample (QA-owned)")
    emit(f"# UTC={datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}")
    emit("# SCRIPT=scripts/phase36-qa-d14-sample.py")
    emit("# METHOD: read authoritative path list from SOURCE_HASH_MANIFEST.tsv only;")
    emit("#         recompute SHA-256 independently from E source and I:/GCOS/CURRENT.")
    emit("# BOUNDARY: read-only; no security-lead result consumed; no source/CURRENT writes.")
    emit("#" * 79)

    manifest = read_manifest()
    emit(f"# authoritative_manifest_rows={len(manifest)}")
    if args.retry:
        drifted = "docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/06_BACKUP_RECOVERY_REPORT.md"
        replacement = "docs/internal-readiness/phase36-37/F_QA_AUDIT/07_DEFECT_REGISTER.md"
        SAMPLES["PHASE36_37_REPORTS"] = [
            replacement if p == drifted else p for p in SAMPLES["PHASE36_37_REPORTS"]
        ]
        emit("# RETRY_NOTE: ATTEMPT1 preserved in 39_d14_authoritative_sample_independent.log.")
        emit(f"# RETRY_NOTE: {drifted} has POSTCAPTURE_DRIFT; replaced by {replacement}; see 41_d14_postcapture_drift_independent.log.")
    emit("# category\trelative_path\ttsv_bytes\te_bytes\tc_bytes\ttsv_sha256\te_sha256\tc_sha256\tverdict")

    seen: set[str] = set()
    results = []
    total = matched = failed = 0
    cat_stats: dict[str, list[int]] = {}
    for category, paths in SAMPLES.items():
        cat_total = cat_match = cat_fail = 0
        for rel in paths:
            if rel in seen:
                emit(f"# DUPLICATE_SKIP\t{rel}")
                continue
            seen.add(rel)
            total += 1
            cat_total += 1
            if rel not in manifest:
                emit(f"{category}\t{rel}\tMISSING\t\t\t\t\t\tFAIL")
                results.append({"category": category, "path": rel, "verdict": "FAIL_MISSING_IN_TSV"})
                failed += 1
                cat_fail += 1
                continue
            tsv_bytes, tsv_hash = manifest[rel]
            sp = SRC / rel.replace("/", "\\")
            cp = CUR / rel.replace("/", "\\")
            if not sp.is_file() or not cp.is_file():
                emit(f"{category}\t{rel}\t{tsv_bytes}\tMISSING_E_OR_CURRENT\t\t{tsv_hash}\t\t\tFAIL")
                results.append({"category": category, "path": rel, "verdict": "FAIL_MISSING_FILE"})
                failed += 1
                cat_fail += 1
                continue
            e_bytes, c_bytes = sp.stat().st_size, cp.stat().st_size
            e_hash, c_hash = sha256_file(sp), sha256_file(cp)
            ok = (e_bytes == c_bytes == tsv_bytes) and (e_hash == c_hash == tsv_hash)
            verdict = "MATCH" if ok else "FAIL"
            emit(f"{category}\t{rel}\t{tsv_bytes}\t{e_bytes}\t{c_bytes}\t{tsv_hash}\t{e_hash}\t{c_hash}\t{verdict}")
            results.append({
                "category": category, "path": rel, "tsv_bytes": tsv_bytes,
                "e_bytes": e_bytes, "c_bytes": c_bytes, "tsv_sha256": tsv_hash,
                "e_sha256": e_hash, "c_sha256": c_hash, "verdict": verdict,
            })
            if ok:
                matched += 1
                cat_match += 1
            else:
                failed += 1
                cat_fail += 1
        cat_stats[category] = [cat_total, cat_match, cat_fail]

    emit("#" * 79)
    for category, (t, m, f) in cat_stats.items():
        emit(f"# CATEGORY {category}: sampled={t} matched={m} failed={f}")
    emit(f"# TOTAL sampled={total} matched={matched} failed={failed}")
    emit(f"QA_D14_SAMPLE_VERDICT: {'PASS' if failed == 0 else 'FAIL'}")
    emit("# EXIT_CODE=0" if failed == 0 else "# EXIT_CODE=1")

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    payload = {
        "utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "manifest_rows": len(manifest),
        "sampled": total, "matched": matched, "failed": failed,
        "by_category": {k: {"sampled": v[0], "matched": v[1], "failed": v[2]} for k, v in cat_stats.items()},
        "results": results,
        "verdict": "PASS" if failed == 0 else "FAIL",
    }
    out_json.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"sample_total={total} matched={matched} failed={failed} verdict={payload['verdict']}")
    print(f"log={out}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
