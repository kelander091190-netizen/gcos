#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 6 Workstream A (D-6) API -> PostgreSQL Outbox same-transaction evidence.

Target: dedicated isolated database on gcos-mvp05-s2-pg16-test only.
No production target, no real provider, no external delivery, no credentials in output.

This script exercises the EXACT INSERT SQL used by apps/api/src/ops/adapters/
postgres-outbox-writer.ts against the real 0031 schema and functions, using the
same least-privilege gcos_app role the API uses. It proves:
  - API INSERT + business write share one transaction (commit / rollback)
  - dedupe conflict resolves to one row
  - rows persist across a new connection (API restart simulation)
  - Worker claim/mark through the 0031 DEFINER functions
  - lease_owner fencing (a stale worker cannot mark a re-claimed event)
  - retry -> DEAD_LETTER transition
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
TEMPLATE_DB = "gcos_phase3_runtime_integration_001"
DB = "gcos_phase6_a_outbox_sametx_pg16_rt_001"

ROOT = HERE.parents[3]
WRITER_SRC = ROOT / "apps/api/src/ops/adapters/postgres-outbox-writer.ts"
SQL31 = ROOT / "infrastructure/db/0031_ops_outbox_persistence.sql"

OWNER_A = "p6a-worker-A"
OWNER_B = "p6a-worker-B"
NOW_MS = 2_000_000_000_000
LEASE_MS = 300_000
MAX_ATTEMPTS = 3

IDS = {
    "commit": "01P6A000000000000000000001",
    "rollback": "01P6A000000000000000000002",
    "dedupe": "01P6A000000000000000000003",
    "fence": "01P6A000000000000000000004",
    "retry": "01P6A000000000000000000005",
}


def env() -> dict[str, str]:
    out: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def psql(dbname: str, user: str, password: str, sql: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={password}", CONTAINER,
         "psql", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", dbname,
         "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )


def step(steps: list, label: str, user: str, pw: str, sql: str,
         *, expect_rc: int = 0, expect_stdout: str | None = None,
         needle: str | None = None) -> str:
    r = psql(DB, user, pw, sql)
    item = {"step": label, "rc": r.returncode,
            "stdout": r.stdout[-1200:], "stderr": r.stderr[-1200:]}
    if expect_stdout is not None:
        item["expected"] = expect_stdout
    if needle is not None:
        item["needle"] = needle
    steps.append(item)
    if r.returncode != expect_rc:
        raise SystemExit(f"UNEXPECTED_RC[{label}] got={r.returncode} want={expect_rc} err={r.stderr[-600:]}")
    combined = f"{r.stdout}\n{r.stderr}"
    if expect_stdout is not None and r.stdout.strip() != expect_stdout:
        raise SystemExit(f"UNEXPECTED_STDOUT[{label}] got={r.stdout.strip()!r} want={expect_stdout!r}")
    if needle is not None and needle not in combined:
        raise SystemExit(f"MISSING_NEEDLE[{label}] {needle}")
    return r.stdout.strip()


def ensure_db(admin_pw: str) -> str:
    assert DB.startswith("gcos_phase6_") and "prod" not in DB
    if psql("postgres", ADMIN_USER, admin_pw,
            f"SELECT 1 FROM pg_database WHERE datname='{DB}'").stdout.strip() == "1":
        return "EXISTING"
    r = psql("postgres", ADMIN_USER, admin_pw,
             f'CREATE DATABASE "{DB}" TEMPLATE "{TEMPLATE_DB}"')
    if r.returncode != 0:
        raise SystemExit(f"CREATE_DATABASE_FAILED {r.stderr[-500:]}")
    return "CREATED"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def insert_sql(dedupe_key: str, oid: str, title: str) -> str:
    """Byte-for-byte column/value shape of PostgresOutboxWriter.INSERT_SQL."""
    return f"""
      INSERT INTO public.ops_outbox_entry
        (id, dedupe_key, scope, principal_id, type, title, body, source_id,
         status, attempts, last_error, created_at, updated_at)
      VALUES ('{oid}','{dedupe_key}','PLATFORM','PLATFORM_SUPPORT',
              'DISPUTE_CREATED','{title}','phase6 same-tx proof',NULL,
              'PENDING',0,NULL,now(),now())
      ON CONFLICT (dedupe_key) DO NOTHING
      RETURNING id;
    """


def main() -> None:
    v = env()
    admin_pw = v["POSTGRES_PASSWORD"]
    app_pw = v["APP_PASSWORD"]
    steps: list = []
    db_state = ensure_db(admin_pw)
    summary: dict[str, object] = {"db": DB, "db_state": db_state, "steps": steps}

    # --- reset only dedicated proof rows (never touch historical data) ---
    step(steps, "A-00 reset proof rows", ADMIN_USER, admin_pw,
         "DELETE FROM public.ops_outbox_entry WHERE dedupe_key LIKE 'phase6-a-%'")

    # --- schema / privilege preconditions ---
    rls = step(steps, "A-01 outbox RLS state", ADMIN_USER, admin_pw,
               "SELECT relrowsecurity::text||'|'||relforcerowsecurity::text FROM pg_class "
               "WHERE oid='public.ops_outbox_entry'::regclass")
    if rls != "false|false":
        raise SystemExit(f"UNEXPECTED_RLS {rls}")
    priv = step(steps, "A-02 gcos_app least privilege", ADMIN_USER, admin_pw,
                "SELECT has_table_privilege('gcos_app','public.ops_outbox_entry','SELECT')::text||'|'||"
                "has_table_privilege('gcos_app','public.ops_outbox_entry','INSERT')::text||'|'||"
                "has_table_privilege('gcos_app','public.ops_outbox_entry','UPDATE')::text||'|'||"
                "has_table_privilege('gcos_app','public.ops_outbox_entry','DELETE')::text")
    if priv != "true|true|false|false":
        raise SystemExit(f"UNEXPECTED_PRIV {priv}")
    fnp = step(steps, "A-03 gcos_app DEFINER EXECUTE", ADMIN_USER, admin_pw,
               "SELECT p.proname||'|'||has_function_privilege('gcos_app',p.oid,'EXECUTE')::text "
               "FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
               "WHERE n.nspname='public' AND p.proname IN "
               "('gcos_ops_outbox_claim','gcos_ops_outbox_mark') ORDER BY p.proname")
    if fnp != "gcos_ops_outbox_claim|true\ngcos_ops_outbox_mark|true":
        raise SystemExit(f"UNEXPECTED_FN_PRIV {fnp!r}")

    # --- same-transaction COMMIT: business write + outbox insert ---
    # product_category_policy is a real tenant-scoped table gcos_app can write
    # (proof business row), used only to demonstrate atomicity of one tx.
    commit_tx = f"""
      BEGIN;
      INSERT INTO public.product_category_policy
        (category_code,status,policy_version,reason,updated_by,updated_at)
      VALUES ('phase6-a-commit','allowed','p6a-1','same-tx proof','gcos_app',now())
      ON CONFLICT (category_code) DO UPDATE SET status=EXCLUDED.status;
      {insert_sql('phase6-a-commit', IDS['commit'], 'P6A commit proof')}
      COMMIT;
    """
    step(steps, "A-04 same-tx COMMIT", APP_USER, app_pw, commit_tx)
    committed = step(steps, "A-05 committed outbox row present", APP_USER, app_pw,
                     f"SELECT count(*)::text FROM public.ops_outbox_entry WHERE id='{IDS['commit']}'",
                     expect_stdout="1")

    # --- same-transaction ROLLBACK: business + outbox both vanish ---
    rollback_tx = f"""
      BEGIN;
      INSERT INTO public.product_category_policy
        (category_code,status,policy_version,reason,updated_by,updated_at)
      VALUES ('phase6-a-rollback','allowed','p6a-1','rollback proof','gcos_app',now())
      ON CONFLICT (category_code) DO UPDATE SET status=EXCLUDED.status;
      {insert_sql('phase6-a-rollback', IDS['rollback'], 'P6A rollback proof')}
      ROLLBACK;
    """
    step(steps, "A-06 same-tx ROLLBACK", APP_USER, app_pw, rollback_tx)
    rolled_back = step(steps, "A-07 rolled-back outbox row absent", APP_USER, app_pw,
                       f"SELECT count(*)::text FROM public.ops_outbox_entry WHERE id='{IDS['rollback']}'",
                       expect_stdout="0")
    biz_rolled_back = step(steps, "A-08 rolled-back business row absent", APP_USER, app_pw,
                           "SELECT count(*)::text FROM public.product_category_policy WHERE category_code='phase6-a-rollback'",
                           expect_stdout="0")

    # --- dedupe conflict: repeated INSERT does not duplicate ---
    step(steps, "A-09 insert dedupe row", APP_USER, app_pw,
         insert_sql('phase6-a-dedupe', IDS['dedupe'], 'P6A dedupe proof'))
    step(steps, "A-10 dedupe conflict no-op", APP_USER, app_pw,
         insert_sql('phase6-a-dedupe', "01P6A000000000000000000099", 'P6A duplicate ignored'))
    dedupe_count = step(steps, "A-11 one row after dedupe conflict", APP_USER, app_pw,
                        "SELECT count(*)::text FROM public.ops_outbox_entry WHERE dedupe_key='phase6-a-dedupe'",
                        expect_stdout="1")

    # --- persistence across a NEW connection (API restart simulation) ---
    persisted = step(steps, "A-12 persistence across new connection", APP_USER, app_pw,
                     f"SELECT status FROM public.ops_outbox_entry WHERE id='{IDS['commit']}'",
                     expect_stdout="PENDING")

    # --- worker claim through DEFINER function ---
    claimed = step(steps, "A-13 worker A claim", APP_USER, app_pw,
                   f"SELECT count(*)::text FROM public.gcos_ops_outbox_claim('{OWNER_A}',10,{NOW_MS},{LEASE_MS}) "
                   "WHERE dedupe_key LIKE 'phase6-a-%'")
    if int(claimed) < 1:
        raise SystemExit(f"CLAIM_EMPTY {claimed}")

    # --- lease fencing: stale owner cannot mark a re-claimed event ---
    # Insert, claim by A, force-expire lease, re-claim by B (generation++),
    # then a mark by stale owner A must fail with OPS_OUTBOX_MARK_FENCED.
    step(steps, "A-15 insert fence row", APP_USER, app_pw,
         insert_sql('phase6-a-fence', IDS['fence'], 'P6A fence proof'))
    step(steps, "A-16a reset fence lease", ADMIN_USER, admin_pw,
         f"UPDATE public.ops_outbox_entry SET lease_owner=NULL, lease_until_ms=0 WHERE id='{IDS['fence']}'")
    step(steps, "A-16 claim fence row by A", APP_USER, app_pw,
         f"SELECT count(*)::text FROM public.gcos_ops_outbox_claim('{OWNER_A}',10,{NOW_MS},{LEASE_MS}) "
         f"WHERE id='{IDS['fence']}'", expect_stdout="1")
    step(steps, "A-17 expire fence lease (admin)", ADMIN_USER, admin_pw,
         f"UPDATE public.ops_outbox_entry SET lease_until_ms=0 WHERE id='{IDS['fence']}'")
    step(steps, "A-18 re-claim fence row by B", APP_USER, app_pw,
         f"SELECT count(*)::text FROM public.gcos_ops_outbox_claim('{OWNER_B}',10,{NOW_MS},{LEASE_MS}) "
         f"WHERE id='{IDS['fence']}'", expect_stdout="1")
    fence = step(steps, "A-19 stale owner A mark fenced", APP_USER, app_pw,
                 f"SELECT public.gcos_ops_outbox_mark('{IDS['fence']}','SENT',NULL,{MAX_ATTEMPTS},'{OWNER_A}')",
                 expect_rc=1, needle="OPS_OUTBOX_MARK_FENCED")
    step(steps, "A-20 rightful owner B marks SENT", APP_USER, app_pw,
         f"SELECT public.gcos_ops_outbox_mark('{IDS['fence']}','SENT',NULL,{MAX_ATTEMPTS},'{OWNER_B}')")
    final_fence = step(steps, "A-21 fence row status SENT", APP_USER, app_pw,
                       f"SELECT status FROM public.ops_outbox_entry WHERE id='{IDS['fence']}'",
                       expect_stdout="SENT")

    # --- retry -> DEAD_LETTER transition ---
    step(steps, "A-22 insert retry row", APP_USER, app_pw,
         insert_sql('phase6-a-retry', IDS['retry'], 'P6A retry proof'))
    for i in range(MAX_ATTEMPTS):
        # After a PENDING mark, lease_owner is cleared and lease_until_ms set to
        # NULL, so the row is immediately claimable again. Reset defensively.
        step(steps, f"A-22a.{i+1} reset retry lease", ADMIN_USER, admin_pw,
             f"UPDATE public.ops_outbox_entry SET lease_owner=NULL, lease_until_ms=0 WHERE id='{IDS['retry']}'")
        step(steps, f"A-23.{i+1} claim retry row", APP_USER, app_pw,
             f"SELECT count(*)::text FROM public.gcos_ops_outbox_claim('{OWNER_A}',10,{NOW_MS},{LEASE_MS}) "
             f"WHERE id='{IDS['retry']}'", expect_stdout="1")
        step(steps, f"A-24.{i+1} mark PENDING (attempt {i+1})", APP_USER, app_pw,
             f"SELECT public.gcos_ops_outbox_mark('{IDS['retry']}','PENDING','retry-sim',{MAX_ATTEMPTS},'{OWNER_A}')")
    dead = step(steps, "A-25 retry row dead-lettered", APP_USER, app_pw,
                f"SELECT status||'|'||attempts::text FROM public.ops_outbox_entry WHERE id='{IDS['retry']}'",
                expect_stdout=f"DEAD_LETTER|{MAX_ATTEMPTS}")

    # cleanup proof rows
    step(steps, "A-26 cleanup proof rows", ADMIN_USER, admin_pw,
         "DELETE FROM public.ops_outbox_entry WHERE dedupe_key LIKE 'phase6-a-%'")

    summary["verdict"] = "PASS"
    summary["evidence"] = {
        "committed_row": committed,
        "rolled_back_row": rolled_back,
        "rolled_back_business_row": biz_rolled_back,
        "dedupe_count": dedupe_count,
        "persisted_status": persisted,
        "claimed": claimed,
        "fence_stale_mark_rc": 1,
        "fence_final_status": final_fence,
        "retry_final": dead,
    }
    summary["sha256"] = {
        "postgres-outbox-writer.ts": sha256(WRITER_SRC),
        "0031_ops_outbox_persistence.sql": sha256(SQL31),
    }
    out = HERE / "P6_A_OUTBOX_SAME_TX_PG16_evidence.json"
    out.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"PHASE6_A_OUTBOX_SAMETX: PASS steps={len(steps)} evidence={out.name}")


if __name__ == "__main__":
    main()
