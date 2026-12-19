#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 13: isolated Up/Down/Up audit for migrations 0037-0039.

Source DB is only dumped. All destructive steps run against an isolated
scratch database. No production DB or real Provider is touched.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P13_MIGRATION_37_38_39_SAFETY.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
SOURCE_DB = "gcos_phase8_e2e_pg16_rt_001"
TARGET_DB = "gcos_phase13_migration_safety_001"
ADMIN = "gcos_test_admin"

MIGRATIONS = [
    "0037_phase13_merchant_rbac_settlement",
    "0038_phase13_reporting_governance",
    "0039_phase13_w3_template_registry",
]
TABLES = [
    "merchant_permission_audit",
    "settlement_application",
    "reporting_metric_snapshot",
    "website_template",
]

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
PW = env["POSTGRES_PASSWORD"]

steps: list[dict] = []


def docker_cmd(args: list[str]) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={PW}", CONTAINER] + args,
        text=True, capture_output=True, timeout=300,
    )
    if r.returncode != 0:
        raise SystemExit(f"DOCKER_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", TARGET_DB, "-X", "-q", "-tA"],
        input=sql, text=True, capture_output=True, timeout=180,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def apply(relative: str) -> None:
    path = ROOT / relative
    r = subprocess.run(
        ["docker", "exec", "-i", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", TARGET_DB, "-X", "-q"],
        input=path.read_text(encoding="utf-8"), text=True, capture_output=True, timeout=240,
    )
    if r.returncode != 0:
        raise SystemExit(f"APPLY_FAILED {relative} rc={r.returncode} err={r.stderr[-1200:]}")
    steps.append({"step": "apply", "file": relative, "result": "PASS"})


def probe() -> dict[str, str]:
    out: dict[str, str] = {}
    for t in TABLES:
        out[f"{t}_exists"] = psql(f"SELECT (to_regclass('public.{t}') IS NOT NULL)::text;")
        out[f"{t}_rls"] = psql(
            f"SELECT CASE WHEN to_regclass('public.{t}') IS NULL THEN 'NA' "
            f"ELSE (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('public.{t}'))::text END;"
        )
        out[f"{t}_force"] = psql(
            f"SELECT CASE WHEN to_regclass('public.{t}') IS NULL THEN 'NA' "
            f"ELSE (SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.{t}'))::text END;"
        )
        for priv in ("SELECT", "INSERT", "UPDATE", "DELETE"):
            out[f"{t}_{priv.lower()}"] = psql(
                f"SELECT CASE WHEN to_regclass('public.{t}') IS NULL THEN 'NA' "
                f"ELSE has_table_privilege('gcos_app','public.{t}','{priv}')::text END;"
            )
    out["gcos_app"] = psql(
        "SELECT rolsuper::text||chr(58)||rolbypassrls::text FROM pg_roles WHERE rolname='gcos_app';"
    )
    out["unrelated_counts"] = psql(
        "SELECT (SELECT count(*) FROM public.ops_ticket)||chr(58)||"
        "(SELECT count(*) FROM public.ops_audit_entry)||chr(58)||"
        "(SELECT count(*) FROM public.ops_outbox_entry)||chr(58)||"
        "(SELECT count(*) FROM public.website)||chr(58)||"
        "(SELECT count(*) FROM public.customer_order);"
    )
    return out


def assert_up(p: dict[str, str]) -> None:
    for t in TABLES:
        assert p[f"{t}_exists"] == "true", (t, p)
        assert p[f"{t}_rls"] == "true" and p[f"{t}_force"] == "true", (t, p)
        assert p[f"{t}_select"] == "true" and p[f"{t}_insert"] == "true", (t, p)
    assert p["merchant_permission_audit_update"] == "false", p
    assert p["merchant_permission_audit_delete"] == "false", p
    assert p["settlement_application_delete"] == "false", p
    assert p["reporting_metric_snapshot_delete"] == "false", p
    assert p["website_template_update"] == "false", p
    assert p["website_template_delete"] == "false", p
    assert p["gcos_app"] == "false:false", p


def assert_down(p: dict[str, str]) -> None:
    for t in TABLES:
        assert p[f"{t}_exists"] == "false", (t, p)
    assert p["gcos_app"] == "false:false", p


docker_cmd(["sh", "-c", f"pg_dump -U {ADMIN} -Fc -d {SOURCE_DB} -f /tmp/p13_snapshot.dump"])
docker_cmd(["dropdb", "-U", ADMIN, "--if-exists", TARGET_DB])
docker_cmd(["createdb", "-U", ADMIN, "-T", "template0", TARGET_DB])
docker_cmd(["sh", "-c", f"pg_restore -U {ADMIN} -d {TARGET_DB} --no-owner /tmp/p13_snapshot.dump"])
steps.append({"step": "snapshot_and_restore", "result": "PASS", "source": SOURCE_DB, "target": TARGET_DB})

baseline = probe()
for base in MIGRATIONS:
    apply(f"infrastructure/db/{base}.sql")
up1 = probe()
assert_up(up1)
steps.append({"step": "up_probe", "result": "PASS"})

for base in reversed(MIGRATIONS):
    apply(f"infrastructure/db/{base}.down.sql")
down = probe()
assert_down(down)
steps.append({"step": "down_probe", "result": "PASS"})

for base in MIGRATIONS:
    apply(f"infrastructure/db/{base}.sql")
up2 = probe()
assert_up(up2)
steps.append({"step": "up_again_probe", "result": "PASS"})

assert baseline["unrelated_counts"] == up1["unrelated_counts"] == down["unrelated_counts"] == up2["unrelated_counts"]
steps.append({"step": "unrelated_tables_unchanged", "result": "PASS", "counts": up2["unrelated_counts"]})

OUT.write_text(json.dumps({
    "task": "GCOS-PHASE13-CORE-COMMERCIAL-OPERATIONS-COMPLETION-001",
    "scope": "isolated_pg16_migration_0037_0038_0039_lifecycle",
    "source_db": SOURCE_DB,
    "target_db": TARGET_DB,
    "source_written": False,
    "steps": steps,
    "baseline": baseline,
    "up1": up1,
    "down": down,
    "up2": up2,
    "result": "PASS",
}, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"result": "PASS", "steps": len(steps), "evidence": str(OUT)}, ensure_ascii=False))
