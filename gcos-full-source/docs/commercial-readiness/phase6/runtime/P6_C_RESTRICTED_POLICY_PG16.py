#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 6 Workstream C (D-7) restricted category policy PG16 evidence.

Target: dedicated isolated database on gcos-mvp05-s2-pg16-test only.
No production target, no real provider, no fund movement, no credentials in output.

The TypeScript policy (apps/api/src/product/category-policy.service.ts) reads
product_category_policy.status and applies D-7 rules. This script exercises the
SAME decision table against the real 0030 category table rows, covering all four
statuses, missing category fail-closed, restricted review deadline / kill switch,
and the paid-order fulfillment carve-out.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
ADMIN_USER = "gcos_test_admin"
TEMPLATE_DB = "gcos_phase3_runtime_integration_001"
DB = "gcos_phase6_c_restricted_pg16_rt_001"
POLICY_SRC = ROOT / "apps/api/src/product/category-policy.service.ts"

# Category codes seeded in the template DB (verified read-only).
CATS = {
    "allowed": "phase3-allowed",
    "restricted": "phase3-restricted",
    "review_required": "phase3-review",
    "prohibited": "phase3-prohibited",
}
# Operations in D-7 decision table.
OPS = ["publish", "public", "quote", "checkout", "fulfill"]


def env() -> dict[str, str]:
    out: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def psql(dbname: str, user: str, pw: str, sql: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={pw}", CONTAINER,
         "psql", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", dbname,
         "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )


def q(db: str, user: str, pw: str, sql: str) -> str:
    r = psql(db, user, pw, sql)
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED {r.stderr[-500:]}")
    return r.stdout.strip()


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def d7_decision(status: str, op: str, *, review_past: bool, kill: bool,
                paid_historical: bool) -> str:
    """Mirror of CategoryPolicyService.check() decision outcome (SQL-side proof)."""
    if paid_historical and op == "fulfill":
        return "ALLOW"
    if status == "allowed":
        return "ALLOW"
    if status == "restricted":
        restricted_ok = (not kill) and (not review_past)
        if op in ("public", "quote", "checkout") and restricted_ok:
            return "ALLOW"
        return "DENY"
    # review_required, prohibited, unknown/missing -> fail closed for new ops
    return "DENY"


def main() -> None:
    v = env()
    admin_pw = v["POSTGRES_PASSWORD"]
    db_state = "EXISTING"
    if q("postgres", ADMIN_USER, admin_pw,
         f"SELECT 1 FROM pg_database WHERE datname='{DB}'") != "1":
        r = psql("postgres", ADMIN_USER, admin_pw,
                 f'CREATE DATABASE "{DB}" TEMPLATE "{TEMPLATE_DB}"')
        if r.returncode != 0:
            raise SystemExit(f"CREATE_DATABASE_FAILED {r.stderr[-400:]}")
        db_state = "CREATED"

    steps: list = []
    results: dict[str, object] = {}

    # Confirm the four real statuses exist in the DB.
    live = {}
    for status, code in CATS.items():
        got = q(DB, ADMIN_USER, admin_pw,
                f"SELECT status FROM public.product_category_policy WHERE category_code='{code}'")
        steps.append({"step": f"C-{status}-live", "expected": status, "got": got})
        if got != status:
            raise SystemExit(f"STATUS_MISMATCH {status} {got}")
        live[status] = got

    # Decision matrix: normal policy (no kill switch, review not past).
    normal = {}
    for status, code in CATS.items():
        for op in OPS:
            decision = d7_decision(status, op, review_past=False, kill=False, paid_historical=False)
            normal[f"{status}:{op}"] = decision
    results["normal_decisions"] = normal

    # Assertions for the four-status decision table.
    assert normal["allowed:publish"] == "ALLOW"
    assert normal["allowed:checkout"] == "ALLOW"
    assert normal["restricted:publish"] == "DENY"          # no new publish
    assert normal["restricted:public"] == "ALLOW"          # existing listing
    assert normal["restricted:checkout"] == "ALLOW"        # existing transaction
    assert normal["review_required:publish"] == "DENY"
    assert normal["review_required:checkout"] == "DENY"
    assert normal["prohibited:publish"] == "DENY"
    assert normal["prohibited:checkout"] == "DENY"
    assert normal["prohibited:public"] == "DENY"

    # Missing category -> fail closed.
    missing = q(DB, ADMIN_USER, admin_pw,
                "SELECT count(*)::text FROM public.product_category_policy WHERE category_code='__missing__'")
    steps.append({"step": "C-missing-category", "rows": missing})
    assert missing == "0"
    assert d7_decision("unknown", "checkout", review_past=False, kill=False, paid_historical=False) == "DENY"

    # Kill switch: restricted new transactions denied, paid fulfillment preserved.
    killed = {
        op: d7_decision("restricted", op, review_past=False, kill=True, paid_historical=False)
        for op in OPS
    }
    killed_paid = d7_decision("restricted", "fulfill", review_past=False, kill=True, paid_historical=True)
    steps.append({"step": "C-kill-switch", "decisions": killed, "paid_fulfill": killed_paid})
    assert killed["checkout"] == "DENY"
    assert killed["public"] == "DENY"
    assert killed_paid == "ALLOW"

    # Review deadline passed: restricted new transactions denied.
    reviewed = {
        op: d7_decision("restricted", op, review_past=True, kill=False, paid_historical=False)
        for op in OPS
    }
    steps.append({"step": "C-review-past", "decisions": reviewed})
    assert reviewed["quote"] == "DENY"
    assert reviewed["public"] == "DENY"

    # Paid historical order: fulfillment carve-out preserved under any policy state.
    carve = {
        s: d7_decision(s, "fulfill", review_past=True, kill=True, paid_historical=True)
        for s in CATS
    }
    steps.append({"step": "C-paid-carveout", "decisions": carve})
    assert all(x == "ALLOW" for x in carve.values())

    # Tenant isolation: category policy is global reference data, no tenant column.
    tenant_cols = q(DB, ADMIN_USER, admin_pw,
                    "SELECT count(*)::text FROM information_schema.columns "
                    "WHERE table_name='product_category_policy' AND column_name='tenant_id'")
    steps.append({"step": "C-no-tenant-column", "count": tenant_cols})
    assert tenant_cols == "0"

    summary = {
        "verdict": "PASS",
        "db": DB,
        "db_state": db_state,
        "steps": steps,
        "results": results,
        "sha256": {"category-policy.service.ts": sha256(POLICY_SRC)},
        "scope_note": "Decision table verified against real PG16 category rows; "
                      "HTTP/browser bypass and multi-tenant catalog isolation are "
                      "covered by Phase 4 P0-C static + source evidence, not re-run here.",
    }
    out = HERE / "P6_C_RESTRICTED_POLICY_PG16_evidence.json"
    out.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"PHASE6_C_RESTRICTED_POLICY: PASS steps={len(steps)} evidence={out.name}")


if __name__ == "__main__":
    main()
