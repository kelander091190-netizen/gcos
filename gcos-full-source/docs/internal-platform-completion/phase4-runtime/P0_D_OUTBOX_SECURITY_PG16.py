#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 4 P0-D isolated PG16 outbox security evidence.

Target: dedicated isolated database on gcos-mvp05-s2-pg16-test only.
No production target, no real provider, no external delivery, no credentials in output.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
CONTAINER = "gcos-mvp05-s2-pg16-test"
ADMIN_USER = "gcos_test_admin"
APP_USER = "gcos_app"
TEMPLATE_DB = "gcos_phase3_runtime_integration_001"
DB = "gcos_phase4_p0_d_outbox_security_pg16_rt_001"

IDS = {
    "a": "01M95P4D000000000000000001",
    "b": "01M95P4D000000000000000002",
    "c": "01M95P4D000000000000000003",
}
WORKER_A = "worker-A-p0d"
WORKER_B = "worker-B-p0d"
WORKER_C = "worker-C-p0d"
NOW_MS = 1_000_000_000_000
LEASE_MS = 300_000


def env() -> dict[str, str]:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            values[k.strip()] = v.strip()
    return values


def psql(dbname: str, user: str, password: str, sql: str) -> subprocess.CompletedProcess:
    cmd = [
        "docker", "exec", "-e", f"PGPASSWORD={password}", CONTAINER,
        "psql", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", dbname,
        "-X", "-q", "-tAc", sql,
    ]
    return subprocess.run(cmd, text=True, capture_output=True, timeout=90)


def step(
    steps: list[dict[str, object]],
    label: str,
    dbname: str,
    user: str,
    password: str,
    sql: str,
    *,
    expect_rc: int = 0,
    expect_stdout: str | None = None,
    expect_needle: str | None = None,
) -> str:
    r = psql(dbname, user, password, sql)
    item: dict[str, object] = {
        "step": label,
        "returncode": r.returncode,
        "stdout_tail": r.stdout[-1000:],
        "stderr_tail": r.stderr[-1000:],
    }
    if expect_stdout is not None:
        item["expected_stdout"] = expect_stdout
    if expect_needle is not None:
        item["expected_needle"] = expect_needle
    steps.append(item)
    if r.returncode != expect_rc:
        raise SystemExit(
            f"UNEXPECTED_RC_{label}: got={r.returncode} want={expect_rc} stderr={r.stderr[-500:]}"
        )
    combined = f"{r.stdout}\n{r.stderr}"
    if expect_stdout is not None and r.stdout.strip() != expect_stdout:
        raise SystemExit(
            f"UNEXPECTED_STDOUT_{label}: got={r.stdout.strip()!r} want={expect_stdout!r}"
        )
    if expect_needle is not None and expect_needle not in combined:
        raise SystemExit(f"MISSING_NEEDLE_{label}: {expect_needle}")
    return r.stdout.strip()


def ensure_db(admin_pw: str) -> str:
    assert DB.startswith("gcos_phase4_") and "prod" not in DB
    exists = psql(
        "postgres", ADMIN_USER, admin_pw,
        f"SELECT 1 FROM pg_database WHERE datname='{DB}'",
    ).stdout.strip()
    if exists == "1":
        return "EXISTING"
    r = psql(
        "postgres", ADMIN_USER, admin_pw,
        f'CREATE DATABASE "{DB}" TEMPLATE "{TEMPLATE_DB}"',
    )
    if r.returncode != 0:
        raise SystemExit(f"CREATE_DATABASE_FAILED: {r.stderr[-500:]}")
    return "CREATED"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    values = env()
    admin_pw = values["POSTGRES_PASSWORD"]
    app_pw = values["APP_PASSWORD"]
    steps: list[dict[str, object]] = []
    db_state = ensure_db(admin_pw)

    # Reset only the dedicated Phase 4 proof rows. Never touch historical data.
    step(
        steps, "P0D-00 reset dedicated proof rows", DB, ADMIN_USER, admin_pw,
        "DELETE FROM public.ops_outbox_entry WHERE dedupe_key LIKE 'phase4-p0d-%'",
    )

    rls = step(
        steps, "P0D-01 table RLS state", DB, ADMIN_USER, admin_pw,
        """SELECT relrowsecurity::text || '|' || relforcerowsecurity::text
             FROM pg_class WHERE oid='public.ops_outbox_entry'::regclass""",
    )
    if rls != "false|false":
        raise SystemExit(f"UNEXPECTED_RLS_STATE: {rls}")

    priv = step(
        steps, "P0D-02 app table and function privileges", DB, ADMIN_USER, admin_pw,
        """SELECT
             has_table_privilege('gcos_app','public.ops_outbox_entry','SELECT')::text || '|' ||
             has_table_privilege('gcos_app','public.ops_outbox_entry','INSERT')::text || '|' ||
             has_table_privilege('gcos_app','public.ops_outbox_entry','UPDATE')::text || '|' ||
             has_table_privilege('gcos_app','public.ops_outbox_entry','DELETE')::text""",
    )
    if priv != "true|true|false|false":
        raise SystemExit(f"UNEXPECTED_PRIVILEGE_MATRIX: {priv}")

    fn_priv = step(
        steps, "P0D-03 app DEFINER function EXECUTE privileges", DB, ADMIN_USER, admin_pw,
        """SELECT p.proname || '|' || has_function_privilege('gcos_app', p.oid, 'EXECUTE')::text
             FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname='public'
              AND p.proname IN ('gcos_ops_outbox_claim','gcos_ops_outbox_mark')
            ORDER BY p.proname""",
    )
    if fn_priv != "gcos_ops_outbox_claim|true\ngcos_ops_outbox_mark|true":
        raise SystemExit(f"UNEXPECTED_FUNCTION_PRIVILEGES: {fn_priv!r}")

    public_grants = step(
        steps, "P0D-04 no PUBLIC table grants", DB, ADMIN_USER, admin_pw,
        """SELECT count(*) FROM information_schema.role_table_grants
            WHERE grantee='PUBLIC' AND table_schema='public'
              AND table_name='ops_outbox_entry'""",
    )
    if public_grants != "0":
        raise SystemExit(f"PUBLIC_GRANTS_PRESENT: {public_grants}")

    step(
        steps, "P0D-05 app direct UPDATE denied", DB, APP_USER, app_pw,
        f"UPDATE public.ops_outbox_entry SET status='SENT' WHERE id='{IDS['a']}'",
        expect_rc=1, expect_needle="permission denied",
    )

    step(
        steps, "P0D-06 app inserts dedicated proof entries", DB, APP_USER, app_pw,
        """
        INSERT INTO public.ops_outbox_entry
          (id, dedupe_key, scope, principal_id, type, title, body)
        VALUES
          ('%s','phase4-p0d-a','PLATFORM','platform-admin-a','PHASE4_P0D_A','A','body-a'),
          ('%s','phase4-p0d-b','PLATFORM','platform-admin-b','PHASE4_P0D_B','B','body-b'),
          ('%s','phase4-p0d-c','PLATFORM','platform-admin-c','PHASE4_P0D_C','C','body-c')
        ON CONFLICT (dedupe_key) DO NOTHING
        """ % (IDS["a"], IDS["b"], IDS["c"]),
    )

    step(
        steps, "P0D-07 deterministic claim ordering setup", DB, ADMIN_USER, admin_pw,
        """
        UPDATE public.ops_outbox_entry
           SET created_at = CASE id
                WHEN '%s' THEN now() - interval '1002 years'
                WHEN '%s' THEN now() - interval '1001 years'
                ELSE now() - interval '1000 years' END,
               status='PENDING', attempts=0, generation=1,
               lease_owner=NULL, lease_until_ms=NULL
         WHERE id IN ('%s','%s','%s')
        """ % (IDS["a"], IDS["b"], IDS["a"], IDS["b"], IDS["c"]),
    )

    claimed_a = step(
        steps, "P0D-08 worker-A claims via DEFINER", DB, APP_USER, app_pw,
        f"SELECT id FROM public.gcos_ops_outbox_claim('{WORKER_A}',1,{NOW_MS},{LEASE_MS})",
        expect_stdout=IDS["a"],
    )
    assert claimed_a == IDS["a"]

    leased_a = step(
        steps, "P0D-09 claim sets owner and increments generation", DB, ADMIN_USER, admin_pw,
        f"""SELECT status || '|' || coalesce(lease_owner,'NULL') || '|' || generation::text
              FROM public.ops_outbox_entry WHERE id='{IDS['a']}'""",
        expect_stdout=f"PENDING|{WORKER_A}|2",
    )
    assert leased_a == f"PENDING|{WORKER_A}|2"

    step(
        steps, "P0D-10 worker-A marks SENT via DEFINER", DB, APP_USER, app_pw,
        f"SELECT public.gcos_ops_outbox_mark('{IDS['a']}'::char(26),'SENT',NULL,5,'{WORKER_A}')",
    )
    sent_a = step(
        steps, "P0D-11 SENT clears lease and preserves attempts", DB, ADMIN_USER, admin_pw,
        f"""SELECT status || '|' || attempts::text || '|' || coalesce(lease_owner,'NULL')
              FROM public.ops_outbox_entry WHERE id='{IDS['a']}'""",
        expect_stdout="SENT|0|NULL",
    )
    assert sent_a == "SENT|0|NULL"

    claimed_b = step(
        steps, "P0D-12 worker-B claims next entry", DB, APP_USER, app_pw,
        f"SELECT id FROM public.gcos_ops_outbox_claim('{WORKER_B}',1,{NOW_MS},{LEASE_MS})",
        expect_stdout=IDS["b"],
    )
    assert claimed_b == IDS["b"]

    step(
        steps, "P0D-13 stale worker mark rejected by fencing", DB, APP_USER, app_pw,
        f"SELECT public.gcos_ops_outbox_mark('{IDS['b']}'::char(26),'SENT',NULL,5,'{WORKER_A}')",
        expect_rc=1, expect_needle="OPS_OUTBOX_MARK_FENCED",
    )
    fenced_b = step(
        steps, "P0D-14 fenced attempt leaves row unchanged", DB, ADMIN_USER, admin_pw,
        f"""SELECT status || '|' || coalesce(lease_owner,'NULL')
              FROM public.ops_outbox_entry WHERE id='{IDS['b']}'""",
        expect_stdout=f"PENDING|{WORKER_B}",
    )
    assert fenced_b == f"PENDING|{WORKER_B}"

    step(
        steps, "P0D-15 current worker mark succeeds", DB, APP_USER, app_pw,
        f"SELECT public.gcos_ops_outbox_mark('{IDS['b']}'::char(26),'SENT',NULL,5,'{WORKER_B}')",
    )

    claimed_c = step(
        steps, "P0D-16 worker-C claims retry-test entry", DB, APP_USER, app_pw,
        f"SELECT id FROM public.gcos_ops_outbox_claim('{WORKER_C}',1,{NOW_MS},{LEASE_MS})",
        expect_stdout=IDS["c"],
    )
    assert claimed_c == IDS["c"]

    step(
        steps, "P0D-17 bounded retry dead-letters via DEFINER", DB, APP_USER, app_pw,
        f"SELECT public.gcos_ops_outbox_mark('{IDS['c']}'::char(26),'PENDING','transient',1,'{WORKER_C}')",
    )
    dead = step(
        steps, "P0D-18 dead-letter state and attempts", DB, ADMIN_USER, admin_pw,
        f"""SELECT status || '|' || attempts::text
              FROM public.ops_outbox_entry WHERE id='{IDS['c']}'""",
        expect_stdout="DEAD_LETTER|1",
    )
    assert dead == "DEAD_LETTER|1"

    step(
        steps, "P0D-19 invalid mark status rejected", DB, APP_USER, app_pw,
        f"SELECT public.gcos_ops_outbox_mark('{IDS['c']}'::char(26),'BOGUS',NULL,5,'{WORKER_C}')",
        expect_rc=1, expect_needle="OPS_OUTBOX_MARK_INVALID",
    )

    tenant_cols = step(
        steps, "P0D-20 no fabricated tenant_id column", DB, ADMIN_USER, admin_pw,
        """SELECT count(*) FROM information_schema.columns
            WHERE table_schema='public' AND table_name='ops_outbox_entry'
              AND column_name='tenant_id'""",
        expect_stdout="0",
    )
    assert tenant_cols == "0"

    evidence = {
        "task": "GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001",
        "workstream": "P0-D",
        "status": "PASS",
        "database": DB,
        "database_state": db_state,
        "template_database": TEMPLATE_DB,
        "container": CONTAINER,
        "boundary": "isolated PG16 only; NOOP delivery; no real external send; no fabricated tenant_id; no production role grant",
        "rls_state": "false|false",
        "privilege_matrix": priv,
        "definer_functions": fn_priv.splitlines(),
        "source_sha256": {
            "0031_ops_outbox_persistence.sql": sha256(
                ROOT / "infrastructure/db/0031_ops_outbox_persistence.sql"
            ),
            "postgres-outbox-source.ts": sha256(
                ROOT / "apps/worker/src/postgres-outbox-source.ts"
            ),
        },
        "conclusion": (
            "Least-privilege application identity + SECURITY DEFINER lifecycle functions + lease_owner fencing "
            "are sufficient for the internal NOOP notification outbox. FORCE RLS is intentionally NOT enabled: "
            "the table has no tenant_id, and adding a synthetic tenant ownership would be false. "
            "Future multi-principal reads should go through a scoped DEFINER read function keyed by scope/principal_id."
        ),
        "steps": steps,
    }
    out = HERE / "P0_D_OUTBOX_SECURITY_PG16_EVIDENCE.json"
    out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"P0_D_OUTBOX_SECURITY_PG16: PASS ({len(steps)} steps)")
    print(out)


if __name__ == "__main__":
    main()
