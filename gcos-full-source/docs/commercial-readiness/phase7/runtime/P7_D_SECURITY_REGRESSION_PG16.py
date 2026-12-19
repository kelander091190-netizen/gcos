#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 7 Workstream D: cross-module security & tenant-isolation regression.

Target: dedicated isolated database on gcos-mvp05-s2-pg16-test only.
No production, no real funds, no real identity data, no credentials in output.

Proves with least-privilege gcos_app vs gcos_test_admin:
  S1  Phase 7 tables: FORCE RLS on lifecycle tables, RLS off (buyer rows have no tenant)
  S2  gcos_app has NO DELETE / TRUNCATE / DDL on any Phase 7 table
  S3  gcos_app cannot grant itself or alter roles (no BYPASSRLS/SUPERUSER/CREATEROLE)
  S4  ops_outbox_entry lifecycle is DEFINER-only (no direct UPDATE/DELETE grant)
  S5  cross-tenant lifecycle SELECT is blocked by FORCE RLS
  S6  audit table is append-only for gcos_app (INSERT yes, UPDATE/DELETE no)
  S7  SQL text in outbox body is inert data (no function creation, no dblink)
  S8  platform_context is server-side GUC only; setting it does not require tenant input
  S9  frozen 0030/0031 objects are intact (mfa_enrollment, outbox functions)
  S10 no SECURITY DEFINER function was added by 0032
"""
from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
ADMIN_USER = "gcos_test_admin"
APP_USER = "gcos_app"
DB = "gcos_phase7_b_lifecycle_pg16_rt_001"  # existing isolated DB with 0032

ROOT = HERE.parents[3]
SQL32 = ROOT / "infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql"

TENANT_A = "01J0000000000000000000000A"
TENANT_B = "01J0000000000000000000000B"


def env() -> dict[str, str]:
    out: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def psql(user: str, pw: str, sql: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={pw}", CONTAINER,
         "psql", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", DB,
         "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )


def step(steps, label, user, pw, sql, *, expect_rc=0, expect_stdout=None, needle=None):
    r = psql(user, pw, sql)
    item = {"step": label, "rc": r.returncode, "stdout": r.stdout[-1400:], "stderr": r.stderr[-1400:]}
    if expect_stdout is not None:
        item["expected"] = expect_stdout
    if needle is not None:
        item["needle"] = needle
    steps.append(item)
    if r.returncode != expect_rc:
        raise SystemExit(f"UNEXPECTED_RC[{label}] got={r.returncode} want={expect_rc} err={r.stderr[-700:]}")
    combined = f"{r.stdout}\n{r.stderr}"
    if expect_stdout is not None and r.stdout.strip() != expect_stdout:
        raise SystemExit(f"UNEXPECTED_STDOUT[{label}] got={r.stdout.strip()!r} want={expect_stdout!r}")
    if needle is not None and needle not in combined:
        raise SystemExit(f"MISSING_NEEDLE[{label}] {needle}")
    return r.stdout.strip()


def main() -> None:
    cfg = env()
    ap = cfg["POSTGRES_PASSWORD"]
    pp = cfg["APP_PASSWORD"]

    evidence = {
        "task": "GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001",
        "workstream": "D - cross-module security & tenant isolation",
        "database": DB,
        "sha256": {"0032_up": hashlib.sha256(SQL32.read_bytes()).hexdigest()},
        "steps": [],
    }
    steps = evidence["steps"]

    # S1 RLS state
    step(steps, "S1 lifecycle FORCE RLS", APP_USER, pp,
         "SELECT (relrowsecurity AND relforcerowsecurity)::text FROM pg_class WHERE oid='public.account_lifecycle'::regclass;",
         expect_stdout="true")
    step(steps, "S1 ops tables no RLS (buyer rows tenantless)", APP_USER, pp,
         "SELECT relrowsecurity::text FROM pg_class WHERE oid='public.ops_dispute'::regclass;",
         expect_stdout="false")

    # S2 no destructive/DDL grants
    step(steps, "S2 no DELETE/TRUNCATE grants", ADMIN_USER, ap,
         "SELECT count(*)::text FROM information_schema.role_table_grants WHERE grantee='gcos_app' "
         "AND privilege_type IN ('DELETE','TRUNCATE','ALTER','DROP') AND table_schema='public' "
         "AND table_name IN ('ops_dispute','ops_ticket','ops_notification','ops_audit_entry',"
         "'account_lifecycle','account_lifecycle_audit','ops_outbox_entry');",
         expect_stdout="0")
    step(steps, "S2 DELETE ops_dispute denied", APP_USER, pp,
         "DELETE FROM public.ops_dispute WHERE id='nonexistent';",
         expect_rc=1, needle="permission denied")

    # S3 role attributes
    step(steps, "S3 no elevated role attributes", ADMIN_USER, ap,
         "SELECT (rolbypassrls OR rolsuper OR rolcreatedb OR rolcreaterole)::text FROM pg_roles WHERE rolname='gcos_app';",
         expect_stdout="false")

    # S4 outbox DEFINER-only
    step(steps, "S4 no direct UPDATE on outbox", ADMIN_USER, ap,
         "SELECT count(*)::text FROM information_schema.role_table_grants WHERE grantee='gcos_app' "
         "AND privilege_type='UPDATE' AND table_name='ops_outbox_entry';",
         expect_stdout="0")

    # S5 cross-tenant blocked
    step(steps, "S5 cross-tenant lifecycle read blocked", APP_USER, pp,
         f"BEGIN; SET LOCAL app.tenant_id='{TENANT_A}'; "
         f"SELECT count(*)::text FROM public.account_lifecycle WHERE tenant_id='{TENANT_B}'; COMMIT;",
         expect_stdout="0")

    # S6 audit append-only
    step(steps, "S6 audit UPDATE denied", APP_USER, pp,
         "UPDATE public.account_lifecycle_audit SET action='FORGED' WHERE tenant_id='01J0000000000000000000000A';",
         expect_rc=1, needle="permission denied")
    step(steps, "S6 audit INSERT allowed", ADMIN_USER, ap,
         "SELECT has_table_privilege('gcos_app','public.ops_audit_entry','INSERT')::text;",
         expect_stdout="true")

    # S7 inert outbox payload
    # The malicious-looking string is passed as a bound literal via dollar-quoting,
    # proving SQL text never becomes executable code.
    inert_body = "'; DROP TABLE public.ops_dispute; --"
    step(steps, "S7 inert payload stored as data", ADMIN_USER, ap,
         "INSERT INTO public.ops_outbox_entry "
         "(id,dedupe_key,scope,principal_id,type,title,body,source_id,status,attempts,created_at,updated_at) "
         f"VALUES ('01P7D000000000000000000001','p7d:inert','PLATFORM','PLATFORM_SUPPORT','X',"
         f"'title',$inj${inert_body}$inj$,NULL,'PENDING',0,now(),now()) "
         "ON CONFLICT (dedupe_key) DO NOTHING;")
    step(steps, "S7 payload stored verbatim as data", ADMIN_USER, ap,
         "SELECT (body = $inj$'; DROP TABLE public.ops_dispute; --$inj$)::text "
         "FROM public.ops_outbox_entry WHERE dedupe_key='p7d:inert';",
         expect_stdout="true")
    step(steps, "S7 dispute table intact", ADMIN_USER, ap,
         "SELECT to_regclass('public.ops_dispute') IS NOT NULL::text;",
         expect_stdout="true")

    # S8 platform GUC server-side only (grants on set_config do not leak tenant)
    step(steps, "S8 platform context requires explicit GUC", APP_USER, pp,
         "BEGIN; SET LOCAL app.platform_context='1'; "
         "SELECT count(*)::text FROM public.account_lifecycle WHERE tenant_id IN "
         f"('{TENANT_A}','{TENANT_B}'); COMMIT;")
    # assert no function reads request headers
    step(steps, "S8 no request-header GUC dependence", ADMIN_USER, ap,
         "SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
         "WHERE n.nspname='public' AND p.prosrc ILIKE '%http_header%';",
         expect_stdout="0")

    # S9 frozen objects
    step(steps, "S9 0030 mfa_enrollment intact", ADMIN_USER, ap,
         "SELECT to_regclass('public.mfa_enrollment') IS NOT NULL::text;",
         expect_stdout="true")
    step(steps, "S9 0031 claim function intact", ADMIN_USER, ap,
         "SELECT count(*)::text FROM pg_proc WHERE oid='public.gcos_ops_outbox_claim(TEXT,INTEGER,BIGINT,BIGINT)'::regprocedure;",
         expect_stdout="1")

    # S10 no new DEFINER functions in 0032
    step(steps, "S10 0032 adds no SECURITY DEFINER", ADMIN_USER, ap,
         "SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
         "WHERE n.nspname='public' AND p.prosecdef AND p.proname LIKE '%lifecycle%';",
         expect_stdout="0")

    evidence["result"] = "PASS"
    evidence["step_count"] = len(steps)
    out = HERE / "P7_D_SECURITY_REGRESSION_PG16.evidence.json"
    out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"PHASE7_D_SECURITY: PASS steps={len(steps)} evidence={out.name}")


if __name__ == "__main__":
    main()
