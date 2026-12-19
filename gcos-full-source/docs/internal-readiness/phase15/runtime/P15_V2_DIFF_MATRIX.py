#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 15 P1-A: build a read-only V2 migration diff matrix.

Sources: file ledger, V2 control tables, isolated PG16 actual schema,
and prior evidence. NO DDL is executed here.
"""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P15_V2_DIFF_MATRIX.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
BASE = ["docker", "exec", "-i", "-e", f"PGPASSWORD={env['POSTGRES_PASSWORD']}", CONTAINER]


def psql(sql: str) -> list[str]:
    r = subprocess.run(
        BASE + ["psql", "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q", "-tA", "-F", "|"],
        input=sql, text=True, capture_output=True, timeout=180,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return [line for line in r.stdout.splitlines() if line.strip()]


def file_ledger() -> list[dict]:
    files = sorted((ROOT / "infrastructure/db").glob("[0-9]*.sql"))
    ups = [f for f in files if not f.name.endswith(".down.sql")]
    rows = []
    for f in ups:
        mid = f.stem
        down = f.with_name(f.stem + ".down.sql")
        rows.append({"migration_id": mid, "file": f.name,
                     "sha256": __import__("hashlib").sha256(f.read_bytes()).hexdigest(),
                     "down_exists": down.exists(),
                     "down_sha256": __import__("hashlib").sha256(down.read_bytes()).hexdigest() if down.exists() else None})
    return rows


def main() -> None:
    files = file_ledger()
    registry = {r.split("|")[0] for r in psql("SELECT DISTINCT migration_id FROM gcos_migration_registry_v2;")}
    current = {r.split("|")[0]: r.split("|")[1] for r in psql("SELECT migration_id,direction FROM gcos_migration_current_v2;")}
    baseline = {r.split("|")[0]: r.split("|")[1] for r in psql("SELECT migration_id,state FROM gcos_migration_baseline_v2;")}
    applied = {r.split("|")[0] for r in psql("SELECT DISTINCT migration_id FROM gcos_migration_applied_v2;")}
    objects = {
        "website_template": psql("SELECT to_regclass('public.website_template') IS NOT NULL;")[0],
        "ops_idempotency_request": psql("SELECT to_regclass('public.ops_idempotency_request') IS NOT NULL;")[0],
        "gcos_platform_report_aggregates": psql("SELECT to_regprocedure('public.gcos_platform_report_aggregates(text,timestamptz,timestamptz,text)') IS NOT NULL;")[0],
        "mfa_recovery_request_tenant_id": psql("SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='mfa_recovery_request' AND column_name='tenant_id';")[0],
    }
    matrix = []
    for f in files:
        mid = f["migration_id"]
        in_registry = mid in registry
        in_current = mid in current
        in_baseline = mid in baseline
        in_applied = mid in applied
        if in_registry and in_current and in_baseline:
            classification = "REGISTERED_AND_APPLIED"
        elif in_registry and in_current and not in_baseline:
            classification = "APPLIED_CURRENT_BASELINE_MISSING"
        elif not in_registry and not in_current and not in_baseline:
            classification = "FILE_ONLY_CONTROL_ABSENT"
        else:
            classification = "PARTIAL_CONTROL_STATE"
        matrix.append({**f, "v2_registry": in_registry, "v2_current": current.get(mid),
                       "v2_baseline": baseline.get(mid), "v2_applied_history": in_applied,
                       "classification": classification})

    out = {
        "generated_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
        "target": {"container": CONTAINER, "database": DB, "production": False},
        "sources": ["file ledger", "gcos_migration_registry_v2", "gcos_migration_current_v2",
                    "gcos_migration_baseline_v2", "gcos_migration_applied_v2", "actual pg_class/information_schema"],
        "file_ledger_up_count": len(files),
        "v2_registry_count": len(registry), "v2_current_count": len(current),
        "v2_baseline_count": len(baseline), "v2_applied_history_count": len(applied),
        "schema_probes": objects,
        "matrix": matrix,
        "summary": {c: sum(1 for m in matrix if m["classification"] == c)
                    for c in sorted({m["classification"] for m in matrix})},
        "secrets_printed": False,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"summary": out["summary"], "schema_probes": objects,
                      "matrix_entries": len(matrix)}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
