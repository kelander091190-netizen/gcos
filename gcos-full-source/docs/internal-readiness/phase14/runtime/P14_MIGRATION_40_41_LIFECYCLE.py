#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 14 P0-B/P1-D: 0040/0041 Up -> Down -> Up lifecycle on the isolated PG16 DB only.

Internal-only. Target is the isolated runtime DB gcos_phase8_e2e_pg16_rt_001.
No production DB, no real money, no Provider, no production Migration.
A logical backup is taken inside the container before any DDL.
"""
from __future__ import annotations

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P14_MIGRATION_40_41_LIFECYCLE.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
PW = env["POSTGRES_PASSWORD"]

BASE_ARGS = ["docker", "exec", "-i", "-e", f"PGPASSWORD={PW}", CONTAINER]


def psql(sql: str, timeout: int = 180) -> str:
    r = subprocess.run(
        BASE_ARGS + ["psql", "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q", "-tA"],
        input=sql, text=True, capture_output=True, timeout=timeout,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1500:]}")
    return r.stdout.strip()


def apply(relative: str, timeout: int = 240) -> None:
    path = ROOT / relative
    r = subprocess.run(
        BASE_ARGS + ["psql", "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q"],
        input=path.read_text(encoding="utf-8"), text=True, capture_output=True, timeout=timeout,
    )
    if r.returncode != 0:
        raise SystemExit(f"APPLY_FAILED {relative} rc={r.returncode} err={r.stderr[-1500:]}")


def logical_backup(tag: str) -> str:
    name = f"/tmp/p14_pre_40_41_{tag}.dump"
    r = subprocess.run(
        BASE_ARGS + ["pg_dump", "-Fc", "-U", ADMIN, "-d", DB, "-f", name],
        text=True, capture_output=True, timeout=300,
    )
    if r.returncode != 0:
        raise SystemExit(f"PG_DUMP_FAILED rc={r.returncode} err={r.stderr[-1500:]}")
    return name


PROBE = (
    "SELECT "
    "(to_regprocedure('public.gcos_platform_report_aggregates(text,timestamptz,timestamptz,text)') IS NOT NULL)::text||'|'||"
    "(SELECT count(*)::text FROM information_schema.columns WHERE table_schema='public' "
    " AND table_name='mfa_recovery_request' AND column_name='tenant_id')||'|'||"
    "(SELECT count(*)::text FROM pg_policies WHERE schemaname='public' "
    " AND tablename='mfa_recovery_request' AND policyname='mfa_recovery_request_tenant_isolation')||'|'||"
    "(to_regprocedure('public.gcos_user_primary_tenant_id(character)') IS NOT NULL)::text||'|'||"
    "(SELECT c.relrowsecurity::text||c.relforcerowsecurity::text FROM pg_class c "
    " WHERE c.oid=to_regclass('public.mfa_recovery_request'))"
    ";"
)

# identity assertion
ident = psql("SELECT current_database()||'|'||current_user;")
if ident != f"{DB}|{ADMIN}":
    raise SystemExit(f"IDENTITY_MISMATCH expected={DB}|{ADMIN} actual={ident}")

steps = []
backup = logical_backup("lifecycle")

up1 = ["0040_phase14_ops_mutation_idempotency", "0041_phase14_mfa_recovery_tenant_isolation"]
down = [
    "0041_phase14_mfa_recovery_tenant_isolation.down",
    "0040_phase14_ops_mutation_idempotency.down",
]

before = psql(PROBE)
for base in up1:
    apply(f"infrastructure/db/{base}.sql")
    steps.append({"phase": "UP1", "migration": base, "result": "PASS"})
after_up1 = psql(PROBE)

for base in down:
    apply(f"infrastructure/db/{base}.sql")
    steps.append({"phase": "DOWN", "migration": base, "result": "PASS"})
after_down = psql(PROBE)

for base in up1:
    apply(f"infrastructure/db/{base}.sql")
    steps.append({"phase": "UP2", "migration": base, "result": "PASS"})
after_up2 = psql(PROBE)

result = {
    "target_db": DB,
    "identity": ident,
    "production_written": False,
    "logical_backup": backup,
    "probe_format": "aggregate_fn_exists|mfa_tenant_col_count|mfa_rls_policy_count|helper_fn_exists|rls+forcerls",
    "before": before,
    "after_up1": after_up1,
    "after_down": after_down,
    "after_up2": after_up2,
    "steps": steps,
    "result": "PASS",
    "executed_at": datetime.now(timezone.utc).isoformat(),
}
OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"result": "PASS", "before": before, "after_up1": after_up1,
                  "after_down": after_down, "after_up2": after_up2,
                  "evidence": str(OUT)}, ensure_ascii=False))
