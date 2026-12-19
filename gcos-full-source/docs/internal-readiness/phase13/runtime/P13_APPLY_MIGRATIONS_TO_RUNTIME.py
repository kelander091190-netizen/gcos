#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Apply Phase 13 migrations to the isolated runtime DB only."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P13_RUNTIME_MIGRATION_APPLY.evidence.json"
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


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q", "-tA"],
        input=sql, text=True, capture_output=True, timeout=180,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def apply(relative: str) -> None:
    path = ROOT / relative
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", DB, "-X", "-q"],
        input=path.read_text(encoding="utf-8"), text=True, capture_output=True, timeout=240,
    )
    if r.returncode != 0:
        raise SystemExit(f"APPLY_FAILED {relative} rc={r.returncode} err={r.stderr[-1200:]}")


migrations = [
    "0037_phase13_merchant_rbac_settlement",
    "0038_phase13_reporting_governance",
    "0039_phase13_w3_template_registry",
]
steps = []
for base in migrations:
    rel = f"infrastructure/db/{base}.sql"
    before = psql("SELECT (to_regclass('public.merchant_permission_audit') IS NOT NULL)::text;")
    apply(rel)
    after = psql("SELECT (to_regclass('public.settlement_application') IS NOT NULL)::text;")
    steps.append({"migration": base, "before_probe": before, "after_probe": after, "result": "PASS"})

OUT.write_text(json.dumps({
    "target_db": DB,
    "production_written": False,
    "steps": steps,
    "result": "PASS",
}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"result": "PASS", "steps": len(steps), "evidence": str(OUT)}, ensure_ascii=False))
