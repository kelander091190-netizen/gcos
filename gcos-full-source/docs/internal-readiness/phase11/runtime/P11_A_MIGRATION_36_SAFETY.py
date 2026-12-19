#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 11 Workstream A: isolated Up/Down/Up audit for migration 0036.

The source database is only dumped. Every destructive step runs against an
isolated scratch database. No production DB or real Provider is touched.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P11_A_MIGRATION_36_SAFETY.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
SOURCE_DB = "gcos_phase8_e2e_pg16_rt_001"
TARGET_DB = "gcos_phase11_migration_safety_001"
ADMIN = "gcos_test_admin"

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
    def table_exists(t: str) -> str:
        return psql(f"SELECT (to_regclass('public.{t}') IS NOT NULL)::text;")

    def relflag(t: str, col: str) -> str:
        return psql(
            f"SELECT CASE WHEN to_regclass('public.{t}') IS NULL THEN 'NA' "
            f"ELSE (SELECT {col} FROM pg_class WHERE oid=to_regclass('public.{t}'))::text END;"
        )

    def grant(t: str, privilege: str) -> str:
        return psql(
            f"SELECT CASE WHEN to_regclass('public.{t}') IS NULL THEN 'NA' "
            f"ELSE has_table_privilege('gcos_app','public.{t}','{privilege}')::text END;"
        )

    out: dict[str, str] = {}
    for t in (
        "provider_merchant_account",
        "merchant_provider_binding",
        "provider_transaction_binding",
        "provider_webhook_event",
    ):
        out[f"{t}_exists"] = table_exists(t)
        out[f"{t}_rls"] = relflag(t, "relrowsecurity")
        out[f"{t}_force_rls"] = relflag(t, "relforcerowsecurity")
        out[f"{t}_select"] = grant(t, "SELECT")
        out[f"{t}_insert"] = grant(t, "INSERT")
    out["account_update"] = grant("provider_merchant_account", "UPDATE")
    out["binding_update"] = grant("merchant_provider_binding", "UPDATE")
    out["transaction_update"] = grant("provider_transaction_binding", "UPDATE")
    out["webhook_update"] = grant("provider_webhook_event", "UPDATE")
    out["webhook_delete"] = grant("provider_webhook_event", "DELETE")
    out["webhook_dedupe_uq"] = psql(
        "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE "
        "conrelid=to_regclass('public.provider_webhook_event') "
        "AND conname='provider_webhook_event_dedupe_uq' AND contype='u')::text;"
    )
    out["transaction_append_trigger"] = psql(
        "SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE "
        "tgrelid=to_regclass('public.provider_transaction_binding') "
        "AND tgname='provider_transaction_binding_append_only' AND NOT tgisinternal)::text;"
    )
    out["webhook_append_trigger"] = psql(
        "SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE "
        "tgrelid=to_regclass('public.provider_webhook_event') "
        "AND tgname='provider_webhook_event_append_only' AND NOT tgisinternal)::text;"
    )
    out["resolver_exists"] = psql(
        "SELECT (to_regprocedure('public.gcos_provider_account_tenant(text,text)') IS NOT NULL)::text;"
    )
    out["resolver_execute"] = psql(
        "SELECT CASE WHEN to_regprocedure('public.gcos_provider_account_tenant(text,text)') IS NULL "
        "THEN 'NA' ELSE has_function_privilege('gcos_app',"
        "'public.gcos_provider_account_tenant(text,text)','EXECUTE')::text END;"
    )
    out["gcos_app"] = psql(
        "SELECT rolsuper::text||chr(58)||rolbypassrls::text FROM pg_roles WHERE rolname='gcos_app';"
    )
    out["unrelated_counts"] = psql(
        "SELECT (SELECT count(*) FROM public.ops_ticket)||chr(58)||"
        "(SELECT count(*) FROM public.ops_audit_entry)||chr(58)||"
        "(SELECT count(*) FROM public.ops_outbox_entry)||chr(58)||"
        "(SELECT count(*) FROM public.account_lifecycle)||chr(58)||"
        "(SELECT count(*) FROM public.financial_account);"
    )
    return out


def assert_up(p: dict[str, str]) -> None:
    for t in (
        "provider_merchant_account",
        "merchant_provider_binding",
        "provider_transaction_binding",
        "provider_webhook_event",
    ):
        assert p[f"{t}_exists"] == "true", (t, p)
        assert p[f"{t}_rls"] == "true", (t, p)
        assert p[f"{t}_force_rls"] == "true", (t, p)
        assert p[f"{t}_select"] == "true" and p[f"{t}_insert"] == "true", (t, p)
    assert p["account_update"] == "true", p
    assert p["binding_update"] == "true", p
    assert p["transaction_update"] == "false", p
    assert p["webhook_update"] == "false" and p["webhook_delete"] == "false", p
    for key in ("webhook_dedupe_uq", "transaction_append_trigger", "webhook_append_trigger",
                "resolver_exists", "resolver_execute"):
        assert p[key] == "true", (key, p)
    assert p["gcos_app"] == "false:false", p


def assert_down(p: dict[str, str]) -> None:
    for t in (
        "provider_merchant_account",
        "merchant_provider_binding",
        "provider_transaction_binding",
        "provider_webhook_event",
    ):
        assert p[f"{t}_exists"] == "false", (t, p)
    assert p["resolver_exists"] == "false", p
    assert p["gcos_app"] == "false:false", p


# 1. Snapshot source; source is never written.
docker_cmd(["sh", "-c", f"pg_dump -U {ADMIN} -Fc -d {SOURCE_DB} -f /tmp/p11_snapshot.dump"])
docker_cmd(["dropdb", "-U", ADMIN, "--if-exists", TARGET_DB])
docker_cmd(["createdb", "-U", ADMIN, "-T", "template0", TARGET_DB])
docker_cmd(["sh", "-c", f"pg_restore -U {ADMIN} -d {TARGET_DB} --no-owner /tmp/p11_snapshot.dump"])
steps.append({"step": "snapshot_and_restore", "result": "PASS", "source": SOURCE_DB, "target": TARGET_DB})

baseline = probe()

# 2. Up -> probe -> Down -> probe -> Up -> probe.
apply("infrastructure/db/0036_phase11_provider_foundation.sql")
up1 = probe()
assert_up(up1)
steps.append({"step": "up_probe", "result": "PASS"})

apply("infrastructure/db/0036_phase11_provider_foundation.down.sql")
down = probe()
assert_down(down)
steps.append({"step": "down_probe", "result": "PASS"})

apply("infrastructure/db/0036_phase11_provider_foundation.sql")
up2 = probe()
assert_up(up2)
steps.append({"step": "up_again_probe", "result": "PASS"})

assert baseline["unrelated_counts"] == up1["unrelated_counts"] == down["unrelated_counts"] == up2["unrelated_counts"]
steps.append({"step": "unrelated_tables_unchanged", "result": "PASS", "counts": up2["unrelated_counts"]})

OUT.write_text(json.dumps({
    "task": "GCOS-PHASE11-AIRWALLEX-FIRST-COMMERCIAL-READINESS-001",
    "scope": "isolated_pg16_migration_0036_lifecycle",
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
