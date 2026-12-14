#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Read-only verifier for the authoritative successor Migration Ledger.

All checks are computed from the registry seed / on-disk files on every run.
No pass/fail result is a hard-coded constant (the historical `FILE_SHA_48`
placeholder has been replaced by a real per-file SHA-256 audit).
"""

from __future__ import annotations

import hashlib
import os
import re
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
sys.path.insert(0, str(SCRIPTS))

from migration_ledger_successor import (  # noqa: E402
    Registry,
    SUCCESSOR_SQL,
    LEGACY_SQL,
    audit_registry_file_sha,
    ROOT as MODULE_ROOT,
)

LEDGER_V2 = ROOT / "docs/MIGRATION_EXECUTION_LEDGER_V2.md"
AUTHORITY = ROOT / "docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md"
EXECUTOR = SCRIPTS / "migration_ledger_executor_v2.py"
LOG_TARGET = (
    ROOT
    / "docs/recovery/post-zip-history/"
    "GCOS_MIGRATION_LEDGER_ROUNDTRIP_REPAIR_001/PHASE_A_VERIFY.log"
)


def run_verification() -> tuple[list[str], int]:
    """Execute every check and return (result_lines, failure_count).

    Kept in a function (rather than module top-level statements) so a self-test
    can override the path constants above and prove that a tampered expected
    SHA produces a real FAIL.
    """
    results: list[str] = []
    failures = 0

    def record(name: str, ok: bool, detail: str) -> None:
        nonlocal failures
        status = "PASS" if ok else "FAIL"
        if not ok:
            failures += 1
        results.append(f"{status} {name}: {detail}")

    registry = Registry.from_successor_sql(SUCCESSOR_SQL, MODULE_ROOT, validate_sha=False)

    # Row/ID counts are derived from the seed structure, not pinned to 48/24.
    up_rows = [row for row in registry.rows if row.direction == "UP"]
    down_rows = [row for row in registry.rows if row.direction == "DOWN"]
    expected_n = len(up_rows)
    structure_ok = (
        expected_n > 0
        and len(down_rows) == expected_n
        and sorted(row.step_order for row in up_rows) == list(range(1, expected_n + 1))
        and sorted(row.step_order for row in down_rows) == list(range(1, expected_n + 1))
    )
    record(
        "REGISTRY_ROWS",
        structure_ok,
        f"up={expected_n} down={len(down_rows)} total={len(registry.rows)} "
        f"(structure-derived, not hardcoded 48)",
    )
    ids = {row.migration_id for row in registry.rows}
    record("REGISTRY_IDS", len(ids) == expected_n, f"ids={len(ids)} expected={expected_n}")
    record(
        "DOWN_EXACT_REVERSE",
        [r.migration_id for r in registry.ordered("DOWN")]
        == list(reversed([r.migration_id for r in registry.ordered("UP")])),
        "DOWN step_order is exact reverse of UP",
    )

    # REAL per-file SHA-256 audit: every registered file recomputed and
    # compared against its ledger expected_sha256, with full diff on failure.
    sha_ok, sha_mismatches, sha_checked = audit_registry_file_sha(registry, MODULE_ROOT)
    record(
        "FILE_SHA",
        sha_ok,
        f"checked={sha_checked}/{len(registry.rows)} "
        f"mismatches={sha_mismatches if sha_mismatches else 'none'}",
    )

    ledger = LEDGER_V2.read_text(encoding="utf-8")
    missing = [
        row.migration_key
        for row in registry.rows
        if f"| {row.migration_id} | {row.direction} | {row.step_order} |" not in ledger
    ]
    record("DERIVED_LEDGER_V2", not missing, f"missing={missing if missing else 'none'}")

    authority = AUTHORITY.read_text(encoding="utf-8")
    successor_sha = hashlib.sha256(SUCCESSOR_SQL.read_bytes()).hexdigest()
    legacy_sha = hashlib.sha256(LEGACY_SQL.read_bytes()).hexdigest()
    record("AUTHORITY_SUCCESSOR_SHA", successor_sha in authority, f"sha={successor_sha}")
    record(
        "AUTHORITY_LEGACY_HISTORICAL",
        legacy_sha in authority and "HISTORICAL — NOT AUTHORITATIVE" in authority,
        f"legacy_sha={legacy_sha}",
    )

    executor_text = EXECUTOR.read_text(encoding="utf-8")
    record(
        "EXECUTOR_USES_SUCCESSOR_ONLY",
        "postgres_migration_ledger_control.sql" not in executor_text
        and "SUCCESSOR_V2" in executor_text
        and "gcos_migration_attempt_begin_v2" in executor_text,
        "executor has no legacy control path and calls _v2 functions",
    )

    # Executor must not fake its file_sha_all_match result either.
    record(
        "EXECUTOR_NO_FAKE_SHA",
        '"file_sha_all_match": True' not in executor_text
        and "audit_registry_file_sha" in executor_text,
        "executor uses the real SHA audit helper instead of a hardcoded True",
    )

    sql_text = SUCCESSOR_SQL.read_text(encoding="utf-8")
    record(
        "SQL_NO_SECURITY_DEFINER",
        re.search(r"SECURITY\s+DEFINER", sql_text, re.IGNORECASE) is None,
        "all functions remain INVOKER",
    )
    names = set(re.findall(r"gcos_migration_[a-z_0-9]+\(", sql_text))
    unversioned = sorted(name for name in names if not name.endswith("_v2("))
    record("SQL_FUNCTIONS_VERSIONED", not unversioned, f"unversioned={unversioned}")

    frozen_prefixes = (
        "0006_orders_delivery",
        "0013_quote_fee",
        "0013_quote_access_write.patch",
        "0014_cart",
        "0014a_cart_guard_fix",
        "0015_security_definer_owner_hardening",
    )
    bad_frozen = []
    for row in registry.rows:
        if any(row.migration_id == prefix for prefix in frozen_prefixes):
            if hashlib.sha256((MODULE_ROOT / row.file_rel).read_bytes()).hexdigest() != row.expected_sha256:
                bad_frozen.append(row.file_rel)
    record("FROZEN_MIGRATIONS_UNCHANGED", not bad_frozen, f"mismatch={bad_frozen}")

    results.append(f"SUMMARY pass={len(results) - failures} fail={failures}")
    if failures == 0:
        results.append("VERIFY V2 PASS — ALL FILE SHA-256 VALUES RECOMPUTED AND MATCH DISK")
    else:
        results.append("VERIFY V2 FAIL — see failed checks above")
    return results, failures


def main() -> int:
    results, failures = run_verification()
    output = "\n".join(results) + "\n"
    print(output, end="")
    # Evidence log write is best-effort; a read-only audit caller may point
    # LOG_TARGET at a scratch directory.
    try:
        LOG_TARGET.parent.mkdir(parents=True, exist_ok=True)
        LOG_TARGET.write_text(output, encoding="utf-8")
    except OSError as exc:  # pragma: no cover - only on unwritable evidence path
        print(f"WARN evidence log write skipped: {exc}", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
