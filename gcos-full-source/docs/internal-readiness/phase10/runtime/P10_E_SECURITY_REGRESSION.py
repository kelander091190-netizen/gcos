#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 10: isolated PG16 security regression after idempotency changes."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "P10_E_SECURITY_REGRESSION.evidence.json"
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
DB = "gcos_phase8_e2e_pg16_rt_001"


def password() -> str:
    out: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out["POSTGRES_PASSWORD"]


def psql(sql: str) -> str:
    r = subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={password()}", CONTAINER, "psql",
         "-v", "ON_ERROR_STOP=1", "-U", "gcos_test_admin", "-d", DB, "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )
    if r.returncode != 0:
        raise SystemExit(f"PSQL_FAILED rc={r.returncode} err={r.stderr[-1000:]}")
    return r.stdout.strip()


checks: dict[str, str] = {
    "app_role_least_privilege": psql(
        "SELECT CASE WHEN rolsuper OR rolbypassrls THEN 'FAIL' ELSE 'PASS' END "
        "FROM pg_roles WHERE rolname='gcos_app';"),
    "owner_legal_hold": psql(
        "SELECT 'platform:account:legal-hold' = ANY(gcos_platform_role_permissions('PLATFORM_OWNER'))::text;"),
    "admin_legal_hold": psql(
        "SELECT 'platform:account:legal-hold' = ANY(gcos_platform_role_permissions('PLATFORM_ADMIN'))::text;"),
    "owner_recovery_approve": psql(
        "SELECT 'platform:account:recovery-approve' = ANY(gcos_platform_role_permissions('PLATFORM_OWNER'))::text;"),
    "support_no_legal_hold": psql(
        "SELECT (NOT ('platform:account:legal-hold' = ANY(gcos_platform_role_permissions('PLATFORM_SUPPORT'))))::text;"),
    "viewer_no_recovery_approve": psql(
        "SELECT (NOT ('platform:account:recovery-approve' = ANY(gcos_platform_role_permissions('PLATFORM_VIEWER'))))::text;"),
    "recovery_request_no_delete_grant": psql(
        "SELECT CASE WHEN count(*)=0 THEN 'PASS' ELSE 'FAIL' END FROM information_schema.role_table_grants "
        "WHERE grantee='gcos_app' AND table_name='mfa_recovery_request' AND privilege_type='DELETE';"),
    "recovery_token_hash_only": psql(
        "SELECT CASE WHEN count(*)=0 THEN 'PASS' ELSE 'FAIL' END FROM public.mfa_recovery_request "
        "WHERE email_token_hash !~ '^[0-9a-f]{64}$';"),
    "idempotency_no_delete_update_grant": psql(
        "SELECT CASE WHEN count(*)=0 THEN 'PASS' ELSE 'FAIL' END FROM information_schema.role_table_grants "
        "WHERE grantee='gcos_app' AND table_name='ops_idempotency_request' "
        "AND privilege_type IN ('DELETE','UPDATE','TRUNCATE');"),
    "idempotency_request_hash_only": psql(
        "SELECT CASE WHEN count(*)=0 THEN 'PASS' ELSE 'FAIL' END FROM public.ops_idempotency_request "
        "WHERE request_hash !~ '^[0-9a-f]{64}$';"),
    "outbox_no_pending": psql(
        "SELECT CASE WHEN count(*)=0 THEN 'PASS' ELSE 'FAIL' END FROM public.ops_outbox_entry WHERE status='PENDING';"),
    "outbox_no_stale_lease": psql(
        "SELECT CASE WHEN count(*)=0 THEN 'PASS' ELSE 'FAIL' END FROM public.ops_outbox_entry "
        "WHERE status IN ('SENT','DEAD_LETTER') AND lease_owner IS NOT NULL;"),
    "rls_membership": psql(
        "SELECT relrowsecurity::text || ':' || relforcerowsecurity::text FROM pg_class "
        "WHERE oid='public.membership'::regclass;"),
    "rls_account_lifecycle": psql(
        "SELECT relrowsecurity::text || ':' || relforcerowsecurity::text FROM pg_class "
        "WHERE oid='public.account_lifecycle'::regclass;"),
    "legal_hold_rows_present": psql(
        "SELECT CASE WHEN count(*)>0 THEN 'PASS' ELSE 'FAIL' END FROM public.account_lifecycle "
        "WHERE legal_hold=true;"),
}

expected = {
    "app_role_least_privilege": "PASS",
    "owner_legal_hold": "true", "admin_legal_hold": "true",
    "owner_recovery_approve": "true",
    "support_no_legal_hold": "true", "viewer_no_recovery_approve": "true",
    "recovery_request_no_delete_grant": "PASS", "recovery_token_hash_only": "PASS",
    "idempotency_no_delete_update_grant": "PASS", "idempotency_request_hash_only": "PASS",
    "outbox_no_pending": "PASS", "outbox_no_stale_lease": "PASS",
    "rls_membership": "true:true", "rls_account_lifecycle": "true:true",
    "legal_hold_rows_present": "PASS",
}
failed = {k: {"actual": v, "expected": expected[k]} for k, v in checks.items() if v != expected[k]}
informational = {
    "pre_existing_dead_letter_count": psql(
        "SELECT count(*)::text FROM public.ops_outbox_entry WHERE status='DEAD_LETTER';"),
    "note": "Dead-letter rows from earlier fault-injection phases are retained; Phase 10 events are SENT.",
}
summary = {
    "workstream": "E",
    "database": DB,
    "checks": checks,
    "expected": expected,
    "failed": failed,
    "informational": informational,
    "result": "PASS" if not failed else "FAIL",
}
OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"result": summary["result"], "checks": len(checks), "failed": failed,
                  "evidence": str(OUT)}, ensure_ascii=False))
if failed:
    raise SystemExit(1)
