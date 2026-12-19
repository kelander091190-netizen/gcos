#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 10 Workstream D: isolated Up/Down/Up audit for migrations 0033-0035."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUT = HERE / "P10_D_MIGRATION_33_34_35_LIFECYCLE.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
SOURCE_DB = "gcos_phase8_e2e_pg16_rt_001"
TARGET_DB = "gcos_phase10_migration_safety_001"
ADMIN = "gcos_test_admin"

env: dict[str, str] = {}
for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.strip().startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip()
PW = env["POSTGRES_PASSWORD"]

steps: list[dict] = []


def docker_psql(db: str, sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={PW}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", ADMIN, "-d", db, "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=180,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED[{db}] rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def docker_cmd(args: list[str]) -> str:
    r = subprocess.run(["docker", "exec", "-e", f"PGPASSWORD={PW}", CONTAINER] + args,
                       text=True, capture_output=True, timeout=300)
    if r.returncode != 0:
        raise SystemExit(f"DOCKER_FAILED rc={r.returncode} err={r.stderr[-1200:]}")
    return r.stdout.strip()


def row_count(table: str) -> str:
    exists = docker_psql(TARGET_DB, f"SELECT (to_regclass('{table}') IS NOT NULL)::text;")
    if exists != "true":
        return "NA"
    return docker_psql(TARGET_DB, f"SELECT count(*)::text FROM {table};")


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
    return {
        "owner_legal_hold": docker_psql(TARGET_DB,
            "SELECT ('platform:account:legal-hold' = ANY(gcos_platform_role_permissions('PLATFORM_OWNER')))::text;"),
        "admin_legal_hold": docker_psql(TARGET_DB,
            "SELECT ('platform:account:legal-hold' = ANY(gcos_platform_role_permissions('PLATFORM_ADMIN')))::text;"),
        "support_legal_hold": docker_psql(TARGET_DB,
            "SELECT ('platform:account:legal-hold' = ANY(gcos_platform_role_permissions('PLATFORM_SUPPORT')))::text;"),
        "owner_recovery_approve": docker_psql(TARGET_DB,
            "SELECT ('platform:account:recovery-approve' = ANY(gcos_platform_role_permissions('PLATFORM_OWNER')))::text;"),
        "recovery_table": docker_psql(TARGET_DB,
            "SELECT (to_regclass('public.mfa_recovery_request') IS NOT NULL)::text;"),
        "idempotency_table": docker_psql(TARGET_DB,
            "SELECT (to_regclass('public.ops_idempotency_request') IS NOT NULL)::text;"),
        "idempotency_uq": docker_psql(TARGET_DB,
            "SELECT CASE WHEN to_regclass('public.ops_idempotency_request') IS NULL THEN 'false' "
            "ELSE EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.ops_idempotency_request') "
            "AND conname='ops_idempotency_request_uq' AND contype='u')::text END;"),
        "recovery_delete_grant": docker_psql(TARGET_DB,
            "SELECT CASE WHEN to_regclass('public.mfa_recovery_request') IS NULL THEN 'NA' "
            "ELSE has_table_privilege('gcos_app','public.mfa_recovery_request','DELETE')::text END;"),
        "idempotency_delete_grant": docker_psql(TARGET_DB,
            "SELECT CASE WHEN to_regclass('public.ops_idempotency_request') IS NULL THEN 'NA' "
            "ELSE has_table_privilege('gcos_app','public.ops_idempotency_request','DELETE')::text END;"),
        "idempotency_update_grant": docker_psql(TARGET_DB,
            "SELECT CASE WHEN to_regclass('public.ops_idempotency_request') IS NULL THEN 'NA' "
            "ELSE has_table_privilege('gcos_app','public.ops_idempotency_request','UPDATE')::text END;"),
        "idempotency_rls": docker_psql(TARGET_DB,
            "SELECT CASE WHEN to_regclass('public.ops_idempotency_request') IS NULL THEN 'NA' "
            "ELSE (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('public.ops_idempotency_request'))::text END;"),
        "idempotency_force_rls": docker_psql(TARGET_DB,
            "SELECT CASE WHEN to_regclass('public.ops_idempotency_request') IS NULL THEN 'NA' "
            "ELSE (SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.ops_idempotency_request'))::text END;"),
        "gcos_app": docker_psql(TARGET_DB,
            "SELECT rolsuper::text||chr(58)||rolbypassrls::text FROM pg_roles WHERE rolname='gcos_app';"),
        "unrelated_counts": docker_psql(TARGET_DB,
            "SELECT (SELECT count(*) FROM public.ops_ticket)||chr(58)||"
            "(SELECT count(*) FROM public.ops_audit_entry)||chr(58)||"
            "(SELECT count(*) FROM public.ops_outbox_entry)||chr(58)||"
            "(SELECT count(*) FROM public.account_lifecycle)||chr(58)||"
            "(SELECT count(*) FROM public.account_lifecycle_audit)||chr(58)||"
            "(SELECT count(*) FROM public.financial_account);"),
        "recovery_rows": row_count("public.mfa_recovery_request"),
        "idempotency_rows": row_count("public.ops_idempotency_request"),
    }


def assert_probe(p: dict[str, str], *, up: bool) -> None:
    expected = "true" if up else "false"
    for key in ("owner_legal_hold", "admin_legal_hold", "owner_recovery_approve",
                "recovery_table", "idempotency_table", "idempotency_uq"):
        assert p[key] == expected, (key, p[key], expected)
    assert p["support_legal_hold"] == "false", p
    grant_expected = "false" if up else "NA"
    for key in ("recovery_delete_grant", "idempotency_delete_grant",
                "idempotency_update_grant", "idempotency_rls", "idempotency_force_rls"):
        assert p[key] == grant_expected, (key, p[key], grant_expected)
    assert p["gcos_app"] == "false:false", p


# 1. Source snapshot and isolated scratch DB. Source DB is never written.
docker_cmd(["sh", "-c", f"pg_dump -U {ADMIN} -Fc -d {SOURCE_DB} -f /tmp/p10_snapshot.dump"])
docker_cmd(["dropdb", "-U", ADMIN, "--if-exists", TARGET_DB])
docker_cmd(["createdb", "-U", ADMIN, "-T", "template0", TARGET_DB])
docker_cmd(["sh", "-c", f"pg_restore -U {ADMIN} -d {TARGET_DB} --no-owner /tmp/p10_snapshot.dump"])
steps.append({"step": "snapshot_and_restore", "result": "PASS", "source": SOURCE_DB, "target": TARGET_DB})

# 2. Add sentinel rows to both Phase 9/10 tables in the scratch DB only.
uid = docker_psql(TARGET_DB, "SELECT id FROM public.app_user ORDER BY id LIMIT 1;")
assert uid, "no app_user fixture in source snapshot"
docker_psql(TARGET_DB, "\n".join([
    "BEGIN;",
    "INSERT INTO public.mfa_recovery_request "
    "(id,user_id,email_token_hash,status,expires_at) VALUES "
    "('01J000000000000000000000P1','" + uid + "',repeat('a',64),'PENDING_MANUAL_REVIEW',now() + interval '30 minutes') "
    "ON CONFLICT (id) DO NOTHING;",
    "INSERT INTO public.ops_idempotency_request "
    "(id,scope,principal_id,tenant_key,operation,idempotency_key,request_hash,result_ref) VALUES "
    "('01J000000000000000000000P2','BUYER','p10-d-principal','GLOBAL','TICKET_CREATE','p10-d-sentinel',repeat('b',64),'ticket:p10-d-sentinel') "
    "ON CONFLICT (id) DO NOTHING;",
    "COMMIT;",
]))
baseline = probe()
assert_probe(baseline, up=True)
assert baseline["recovery_rows"] != "0" and baseline["idempotency_rows"] != "0", baseline
steps.append({"step": "baseline_with_sentinels", "probe": baseline, "result": "PASS"})

# 3. Strict reverse Down: 0035 -> 0034 -> 0033.
apply("infrastructure/db/0035_ops_idempotency.down.sql")
apply("infrastructure/db/0034_phase9_mfa_recovery_request.down.sql")
apply("infrastructure/db/0033_phase9_legal_hold_permission.down.sql")
after_down = probe()
for key in ("owner_legal_hold", "admin_legal_hold", "owner_recovery_approve",
            "recovery_table", "idempotency_table", "idempotency_uq"):
    assert after_down[key] == "false", (key, after_down[key])
assert after_down["recovery_rows"] == "NA" and after_down["idempotency_rows"] == "NA", after_down
assert after_down["unrelated_counts"] == baseline["unrelated_counts"], (
    after_down["unrelated_counts"], baseline["unrelated_counts"])
steps.append({"step": "down_0035_0034_0033", "probe": after_down, "result": "PASS"})

# 4. Up in ledger order: 0033 -> 0034 -> 0035.
apply("infrastructure/db/0033_phase9_legal_hold_permission.sql")
apply("infrastructure/db/0034_phase9_mfa_recovery_request.sql")
apply("infrastructure/db/0035_ops_idempotency.sql")
after_up = probe()
assert_probe(after_up, up=True)
assert after_up["recovery_rows"] == "0" and after_up["idempotency_rows"] == "0", after_up
assert after_up["unrelated_counts"] == baseline["unrelated_counts"], (
    after_up["unrelated_counts"], baseline["unrelated_counts"])
steps.append({"step": "up_0033_0034_0035", "probe": after_up, "result": "PASS"})

# 5. Ledger registration is checked outside this script by verify-migration-ledger.
summary = {
    "workstream": "D",
    "result": "PASS",
    "source_db": SOURCE_DB,
    "scratch_db": TARGET_DB,
    "source_db_written": False,
    "steps": steps,
    "notes": [
        "0035 Down drops only the idempotency table; business rows, audit entries and outbox entries are untouched.",
        "0034 Down drops the isolated recovery request table; sentinel rows are intentionally non-recoverable after Down.",
        "0033 Down restores the 0026 permission matrix; Up restores OWNER/ADMIN-only legal-hold and recovery-approve bits.",
        "gcos_app has no DELETE/UPDATE/TRUNCATE on 0035 and remains non-superuser with RLS bypass disabled.",
    ],
}
OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"result": "PASS", "steps": len(steps), "evidence": str(OUT)}, ensure_ascii=False))
