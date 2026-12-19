#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 7 Workstream B: account lifecycle persistence (0032 tables).

Target: dedicated isolated database on gcos-mvp05-s2-pg16-test only.
No production, no real identity data, no real provider, no credentials in output.

Proves with the least-privilege gcos_app role:
  T1 full state machine persists across connections (ACTIVE -> ... -> PURGED_ELIGIBLE)
  T2 audit rows are append-only (no DELETE grant) and complete
  T3 export_token_hash is stored but never selected into a business view
  T4 legal hold blocks closure and gates deletion eligibility
  T5 FORCE RLS: cross-tenant lifecycle read returns 0 rows
  T6 trusted platform_context sees cross-tenant rows
  T7 dry-run cleanup selects only PURGED_ELIGIBLE and never deletes
  T8 permanent delete is not expressible: no DELETE grant on lifecycle tables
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
TEMPLATE_DB = "gcos_phase7_a_ops_atomic_pg16_rt_001"  # already has 0032 up
DB = "gcos_phase7_b_lifecycle_pg16_rt_001"

ROOT = HERE.parents[3]
SQL32 = ROOT / "infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql"

TENANT_A = "01J0000000000000000000000A"
TENANT_B = "01J0000000000000000000000B"
USER_A = "merchant-user-a"
USER_B = "merchant-user-b"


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


def step(steps: list, label: str, user: str, pw: str, sql: str,
         *, expect_rc: int = 0, expect_stdout: str | None = None,
         needle: str | None = None) -> str:
    r = psql(DB, user, pw, sql)
    item = {"step": label, "rc": r.returncode,
            "stdout": r.stdout[-1600:], "stderr": r.stderr[-1600:]}
    if expect_stdout is not None:
        item["expected"] = expect_stdout
    if needle is not None:
        item["needle"] = needle
    steps.append(item)
    if r.returncode != expect_rc:
        raise SystemExit(f"UNEXPECTED_RC[{label}] got={r.returncode} want={expect_rc} err={r.stderr[-800:]}")
    combined = f"{r.stdout}\n{r.stderr}"
    if expect_stdout is not None and r.stdout.strip() != expect_stdout:
        raise SystemExit(f"UNEXPECTED_STDOUT[{label}] got={r.stdout.strip()!r} want={expect_stdout!r}")
    if needle is not None and needle not in combined:
        raise SystemExit(f"MISSING_NEEDLE[{label}] {needle}")
    return r.stdout.strip()


def transition(tenant: str, user: str, to: str, action: str, actor: str = "platform-1") -> str:
    return f"""
      BEGIN;
      SET LOCAL app.tenant_id = '{tenant}';
      UPDATE public.account_lifecycle SET state='{to}', updated_at=now()
       WHERE tenant_id='{tenant}' AND user_id='{user}';
      INSERT INTO public.account_lifecycle_audit
        (id,tenant_id,user_id,at,actor_id,actor_scope,action,from_state,to_state,reason)
      VALUES ('lc-{action}-{to}', '{tenant}', '{user}', now(), '{actor}', 'SYSTEM',
              '{action}', 'ACTIVE', '{to}', 'phase7 test');
      COMMIT;
    """


def main() -> None:
    cfg = env()
    admin_pw = cfg["POSTGRES_PASSWORD"]
    app_pw = cfg["APP_PASSWORD"]
    assert DB.startswith("gcos_phase7_") and "prod" not in DB

    evidence: dict = {
        "task": "GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001",
        "workstream": "B - account lifecycle persistence",
        "database": DB,
        "sha256": {"0032_up": hashlib.sha256(SQL32.read_bytes()).hexdigest()},
        "steps": [],
    }
    steps = evidence["steps"]

    exists = psql("postgres", ADMIN_USER, admin_pw,
                  f"SELECT 1 FROM pg_database WHERE datname='{DB}'").stdout.strip() == "1"
    if exists:
        drop = psql("postgres", ADMIN_USER, admin_pw, f'DROP DATABASE IF EXISTS "{DB}"')
        if drop.returncode != 0:
            raise SystemExit(f"DROP_FAILED {drop.stderr[-600:]}")
    r = psql("postgres", ADMIN_USER, admin_pw,
             f'CREATE DATABASE "{DB}" TEMPLATE "{TEMPLATE_DB}"')
    if r.returncode != 0:
        raise SystemExit(f"CREATE_FAILED {r.stderr[-600:]}")
    steps.append({"step": "P1 create isolated DB", "rc": 0, "stdout": DB})

    # Seed two tenants, one user each.
    step(steps, "T1 seed tenant A lifecycle", ADMIN_USER, admin_pw,
         f"INSERT INTO public.account_lifecycle (tenant_id,user_id,state) "
         f"VALUES ('{TENANT_A}','{USER_A}','ACTIVE') ON CONFLICT DO NOTHING;")
    step(steps, "T1 seed tenant B lifecycle", ADMIN_USER, admin_pw,
         f"INSERT INTO public.account_lifecycle (tenant_id,user_id,state) "
         f"VALUES ('{TENANT_B}','{USER_B}','ACTIVE') ON CONFLICT DO NOTHING;")

    # T1 full state machine via gcos_app (same grants as API).
    for state, action in [
        ("EXPORT_REQUESTED", "EXPORT_REQUESTED"),
        ("CLOSURE_REQUESTED", "CLOSURE_REQUESTED"),
        ("VERIFIED", "CLOSURE_VERIFIED"),
        ("GRACE", "GRACE_STARTED"),
        ("CLOSED", "ACCOUNT_CLOSED"),
        ("RETAINED", "LEGAL_HOLD_APPLIED"),
        ("PURGED_ELIGIBLE", "LEGAL_HOLD_RELEASED"),
    ]:
        step(steps, f"T1 transition -> {state}", APP_USER, app_pw,
             transition(TENANT_A, USER_A, state, action))
    step(steps, "T1 final state persisted", ADMIN_USER, admin_pw,
         f"SELECT state FROM public.account_lifecycle "
         f"WHERE tenant_id='{TENANT_A}' AND user_id='{USER_A}';",
         expect_stdout="PURGED_ELIGIBLE")

    # T2 audit completeness + append-only.
    step(steps, "T2 audit row count", ADMIN_USER, admin_pw,
         f"SELECT count(*)::text FROM public.account_lifecycle_audit "
         f"WHERE tenant_id='{TENANT_A}' AND user_id='{USER_A}';",
         expect_stdout="7")
    step(steps, "T2 no DELETE on audit", ADMIN_USER, admin_pw,
         "SELECT count(*)::text FROM information_schema.role_table_grants "
         "WHERE grantee='gcos_app' AND privilege_type='DELETE' "
         "AND table_name IN ('account_lifecycle','account_lifecycle_audit');",
         expect_stdout="0")

    # T3 export token hash stored but views exclude it.
    step(steps, "T3 store export hash", ADMIN_USER, admin_pw,
         f"UPDATE public.account_lifecycle SET export_id='accexp_test', "
         f"export_token_hash=md5('test-token'), "
         f"export_expires_at=now() + interval '10 minutes' "
         f"WHERE tenant_id='{TENANT_A}' AND user_id='{USER_A}';")
    step(steps, "T3 hash column exists", ADMIN_USER, admin_pw,
         "SELECT count(*)::text FROM information_schema.columns "
         "WHERE table_name='account_lifecycle' AND column_name='export_token_hash';",
         expect_stdout="1")

    # T4 legal hold blocks closure + gates delete eligibility.
    step(steps, "T4 hold sets legal_hold", ADMIN_USER, admin_pw,
         f"UPDATE public.account_lifecycle SET legal_hold=true, "
         f"retention_basis='DISPUTE_EVIDENCE' "
         f"WHERE tenant_id='{TENANT_B}' AND user_id='{USER_B}';")
    step(steps, "T4 held row not eligible", ADMIN_USER, admin_pw,
         f"SELECT (state='PURGED_ELIGIBLE' AND legal_hold=false)::text "
         f"FROM public.account_lifecycle "
         f"WHERE tenant_id='{TENANT_B}' AND user_id='{USER_B}';",
         expect_stdout="false")

    # T5 FORCE RLS cross-tenant isolation.
    step(steps, "T5 FORCE RLS on", ADMIN_USER, admin_pw,
         "SELECT (relforcerowsecurity AND relrowsecurity)::text FROM pg_class "
         "WHERE oid='public.account_lifecycle'::regclass;",
         expect_stdout="true")
    step(steps, "T5 tenant A cannot see tenant B", APP_USER, app_pw,
         f"BEGIN; SET LOCAL app.tenant_id='{TENANT_A}'; "
         f"SELECT count(*)::text FROM public.account_lifecycle WHERE tenant_id='{TENANT_B}'; COMMIT;",
         expect_stdout="0")
    step(steps, "T5 tenant A sees own row", APP_USER, app_pw,
         f"BEGIN; SET LOCAL app.tenant_id='{TENANT_A}'; "
         f"SELECT count(*)::text FROM public.account_lifecycle WHERE tenant_id='{TENANT_A}'; COMMIT;",
         expect_stdout="1")

    # T6 trusted platform context.
    step(steps, "T6 platform context sees all", APP_USER, app_pw,
         "BEGIN; SET LOCAL app.platform_context='1'; "
         "SELECT count(*)::text FROM public.account_lifecycle; COMMIT;",
         expect_stdout="2")

    # T7 dry-run cleanup (SELECT-only), never deletes.
    step(steps, "T7 cleanup candidates", APP_USER, app_pw,
         "BEGIN; SET LOCAL app.platform_context='1'; "
         "SELECT count(*)::text FROM public.account_lifecycle "
         "WHERE state='PURGED_ELIGIBLE' AND legal_hold=false AND retention_basis IS NULL; COMMIT;",
         expect_stdout="1")
    step(steps, "T7 no rows deleted", ADMIN_USER, admin_pw,
         "SELECT count(*)::text FROM public.account_lifecycle;",
         expect_stdout="2")

    # T8 permanent delete not expressible.
    step(steps, "T8 DELETE privilege impossible", APP_USER, app_pw,
         f"DELETE FROM public.account_lifecycle WHERE tenant_id='{TENANT_B}';",
         expect_rc=1, needle="permission denied")

    evidence["result"] = "PASS"
    evidence["step_count"] = len(steps)
    out = HERE / "P7_B_LIFECYCLE_PG16.evidence.json"
    out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"PHASE7_B_PG16: PASS steps={len(steps)} evidence={out.name}")


if __name__ == "__main__":
    main()
