#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 9: isolated snapshot lifecycle test for migrations 0033/0034."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P9_E_MIGRATION33_34_LIFECYCLE.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
SOURCE_DB = "gcos_phase8_e2e_pg16_rt_001"
TARGET_DB = "gcos_phase9_migration_safety_001"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
PW = env["POSTGRES_PASSWORD"]


def docker_psql(db: str, sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", db, "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED[{db}] rc={r.returncode} err={r.stderr[-900:]}")
    return r.stdout.strip()


def docker_cmd(args: list[str]) -> str:
    r = subprocess.run(["docker", "exec", "-e", f"PGPASSWORD={PW}", CONTAINER] + args,
                       text=True, capture_output=True, timeout=300)
    if r.returncode != 0:
        raise SystemExit(f"DOCKER_FAILED rc={r.returncode} err={r.stderr[-900:]}")
    return r.stdout.strip()


def apply(relative: str) -> None:
    path = ROOT / relative
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", TARGET_DB, "-X", "-q"],
        input=path.read_text(encoding="utf-8"), text=True, capture_output=True, timeout=180,
    )
    if r.returncode != 0:
        raise SystemExit(f"APPLY_FAILED {relative} rc={r.returncode} err={r.stderr[-900:]}")


def permission_probe() -> dict[str, str]:
    return {
        "owner_legal_hold": docker_psql(TARGET_DB,
            "SELECT 'platform:account:legal-hold' = ANY(gcos_platform_role_permissions('PLATFORM_OWNER'))::text;"),
        "support_legal_hold": docker_psql(TARGET_DB,
            "SELECT 'platform:account:legal-hold' = ANY(gcos_platform_role_permissions('PLATFORM_SUPPORT'))::text;"),
        "recovery_table_exists": docker_psql(TARGET_DB,
            "SELECT CASE WHEN to_regclass('public.mfa_recovery_request') IS NULL THEN 'false' ELSE 'true' END;"),
    }


steps: list[dict] = []
# 1. Logical snapshot of the live fixture DB; no writes to the source.
docker_cmd(["sh", "-c", f"pg_dump -U {ADMIN} -Fc -d {SOURCE_DB} -f /tmp/p9_snapshot.dump"])
docker_cmd(["dropdb", "-U", ADMIN, "--if-exists", TARGET_DB])
docker_cmd(["createdb", "-U", ADMIN, "-T", "template0", TARGET_DB])
docker_cmd(["sh", "-c", f"pg_restore -U {ADMIN} -d {TARGET_DB} --no-owner --no-privileges /tmp/p9_snapshot.dump"])
steps.append({"step": "snapshot_and_restore", "result": "PASS", "target": TARGET_DB})

initial = permission_probe()
steps.append({"step": "initial", "probe": initial})

# 2. Down 0034 then Down 0033, restoring the 0026 matrix.
apply("infrastructure/db/0034_phase9_mfa_recovery_request.down.sql")
apply("infrastructure/db/0033_phase9_legal_hold_permission.down.sql")
after_down = permission_probe()
assert after_down["recovery_table_exists"] == "false", after_down
assert after_down["owner_legal_hold"] == "false", after_down
steps.append({"step": "down_0034_down_0033", "probe": after_down, "result": "PASS"})

# 3. Up 0033 then Up 0034, restoring Phase 9 capability.
apply("infrastructure/db/0033_phase9_legal_hold_permission.sql")
apply("infrastructure/db/0034_phase9_mfa_recovery_request.sql")
after_up = permission_probe()
assert after_up["recovery_table_exists"] == "true", after_up
assert after_up["owner_legal_hold"] == "true", after_up
assert after_up["support_legal_hold"] == "false", after_up
steps.append({"step": "up_0033_up_0034", "probe": after_up, "result": "PASS"})

summary = {
    "workstream": "E", "source_db": SOURCE_DB, "scratch_db": TARGET_DB,
    "source_db_written": False, "steps": steps,
    "note": "0033/0034 are not covered by verify-migration-ledger (34 legacy files only); "
            "they are registered in the Phase 9 evidence index with SHA-256.",
    "result": "PASS",
}
OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"result": "PASS", "evidence": str(OUT)}, ensure_ascii=False))
