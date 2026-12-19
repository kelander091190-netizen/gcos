#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 7 Workstream A: Ops business write + 0031 outbox in ONE transaction.

Target: dedicated isolated database on gcos-mvp05-s2-pg16-test only.
No production, no real provider, no real funds, no real identity data, no
credentials in output. All rows are synthetic test fixtures.

Proves against the real 0031/0032 schema using the least-privilege gcos_app:
  T1  migration 0032 up creates all 8 Phase 7 tables
  T2  transaction COMMIT: dispute + audit + outbox all persist
  T3  fault injection: failure AFTER business write rolls back ALL three
  T4  dedupe conflict resolves to one outbox row, no duplicate
  T5  gcos_app has NO DELETE / BYPASSRLS / SUPERUSER on Phase 7 tables
  T6  lifecycle FORCE RLS blocks cross-tenant read
  T7  server-side platform_context sees cross-tenant (trusted path only)
  T8  rows survive a new connection (API/worker restart simulation)
  T9  Worker claim/mark via 0031 DEFINER functions; lease fencing holds
  T10 migration 0032 DOWN drops only Phase 7 tables (non-empty data loss is
      expected and is NOT executed against any authoritative database)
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
DB = "gcos_phase7_a_ops_atomic_pg16_rt_001"

ROOT = HERE.parents[3]
SQL32 = ROOT / "infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql"
SQL32_DOWN = ROOT / "infrastructure/db/0032_phase7_ops_lifecycle_persistence.down.sql"

TENANT_A = "01J0000000000000000000000A"
TENANT_B = "01J0000000000000000000000B"
OWNER_A = "p7a-worker-A"
OWNER_B = "p7a-worker-B"

# 26-char outbox ids (CHAR(26)); dispute/audit ids are TEXT.
IDS = {
    "commit": "01P7A000000000000000000001",
    "rollback": "01P7A000000000000000000002",
    "dedupe": "01P7A000000000000000000003",
    "fence": "01P7A000000000000000000004",
}
DISPUTE_IDS = {k: f"p7a-dispute-{k}" for k in IDS}
AUDIT_IDS = {k: f"p7a-audit-{k}" for k in IDS}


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


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def atomic_sql(key: str, oid: str, dispute_id: str, audit_id: str, *, fail: bool) -> str:
    """Exact column/value shape of PostgresOpsStore.createDispute()."""
    return f"""
      BEGIN;
      INSERT INTO public.ops_dispute
        (id, order_no, tenant_id, buyer_ref, reason, status,
         resolution_reason, resolved_by, created_at, updated_at)
      VALUES ('{dispute_id}','GC-20260101-ABC12345',NULL,
              'guest_01J00000000000000000000001','订单商品未交付','OPEN',
              NULL,NULL,now(),now());
      INSERT INTO public.ops_audit_entry
        (id, actor_scope, actor_id, actor_role, action, target, reason,
         result, request_id, created_at)
      VALUES ('{audit_id}','BUYER','guest_01J00000000000000000000001','BUYER',
              'DISPUTE_CREATED','dispute:{dispute_id}','订单商品未交付',
              'success','req-phase7',now());
      INSERT INTO public.ops_outbox_entry
        (id, dedupe_key, scope, principal_id, type, title, body, source_id,
         status, attempts, last_error, created_at, updated_at)
      VALUES ('{oid}','{key}','PLATFORM','PLATFORM_SUPPORT','DISPUTE_CREATED',
              '新争议 {dispute_id}','phase7 same-tx proof','{dispute_id}',
              'PENDING',0,NULL,now(),now())
      ON CONFLICT (dedupe_key) DO NOTHING;
      {"SELECT 1/0;" if fail else ""}
      COMMIT;
    """


def main() -> None:
    cfg = env()
    admin_pw = cfg["POSTGRES_PASSWORD"]
    app_pw = cfg["APP_PASSWORD"]
    assert DB.startswith("gcos_phase7_") and "prod" not in DB

    evidence: dict = {
        "task": "GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001",
        "workstream": "A - Ops persistence + outbox atomicity",
        "database": DB,
        "template": TEMPLATE_DB,
        "sha256": {
            "0032_up": sha256(SQL32),
            "0032_down": sha256(SQL32_DOWN),
        },
        "steps": [],
    }
    steps = evidence["steps"]

    # --- prepare isolated DB from a template that already has 0001-0031 ---
    exists = psql("postgres", ADMIN_USER, admin_pw,
                  f"SELECT 1 FROM pg_database WHERE datname='{DB}'").stdout.strip() == "1"
    if exists:
        drop = psql("postgres", ADMIN_USER, admin_pw, f'DROP DATABASE IF EXISTS "{DB}"')
        steps.append({"step": "P0 drop prior evidence DB", "rc": drop.returncode,
                      "stdout": drop.stdout[-800:], "stderr": drop.stderr[-800:]})
        if drop.returncode != 0:
            raise SystemExit(f"P0_DROP_FAILED {drop.stderr[-800:]}")
    r = psql("postgres", ADMIN_USER, admin_pw,
             f'CREATE DATABASE "{DB}" TEMPLATE "{TEMPLATE_DB}"')
    if r.returncode != 0:
        raise SystemExit(f"CREATE_DATABASE_FAILED {r.stderr[-800:]}")
    steps.append({"step": "P1 create isolated DB", "rc": 0, "stdout": DB})

    up_sql = SQL32.read_text(encoding="utf-8")
    down_sql = SQL32_DOWN.read_text(encoding="utf-8")

    # --- T1 migration up ---
    r = psql(DB, ADMIN_USER, admin_pw, up_sql)
    steps.append({"step": "T1 migration 0032 UP", "rc": r.returncode,
                  "stdout": r.stdout[-1200:], "stderr": r.stderr[-1200:]})
    if r.returncode != 0:
        raise SystemExit(f"T1_UP_FAILED {r.stderr[-800:]}")
    step(steps, "T1 table count", ADMIN_USER, admin_pw,
         "SELECT count(*)::text FROM pg_tables WHERE schemaname='public' AND tablename IN "
         "('ops_dispute','ops_dispute_evidence','ops_ticket','ops_ticket_reply',"
         "'ops_notification','ops_audit_entry','account_lifecycle','account_lifecycle_audit');",
         expect_stdout="8")

    # --- T2 atomic COMMIT (app role, exact same grants as API) ---
    step(steps, "T2 atomic commit", APP_USER, app_pw,
         atomic_sql("p7a:dispute:commit:created", IDS["commit"],
                    DISPUTE_IDS["commit"], AUDIT_IDS["commit"], fail=False))
    step(steps, "T2 dispute persisted", APP_USER, app_pw,
         f"SELECT count(*)::text FROM public.ops_dispute WHERE id='{DISPUTE_IDS['commit']}';",
         expect_stdout="1")
    step(steps, "T2 audit persisted", APP_USER, app_pw,
         f"SELECT count(*)::text FROM public.ops_audit_entry WHERE id='{AUDIT_IDS['commit']}';",
         expect_stdout="1")
    step(steps, "T2 outbox persisted", APP_USER, app_pw,
         f"SELECT count(*)::text FROM public.ops_outbox_entry WHERE id='{IDS['commit']}';",
         expect_stdout="1")

    # --- T3 fault injection: divide-by-zero AFTER all three writes ---
    step(steps, "T3 injected failure rolls back", APP_USER, app_pw,
         atomic_sql("p7a:dispute:rollback:created", IDS["rollback"],
                    DISPUTE_IDS["rollback"], AUDIT_IDS["rollback"], fail=True),
         expect_rc=1, needle="division by zero")
    step(steps, "T3 no dispute row", ADMIN_USER, admin_pw,
         f"SELECT count(*)::text FROM public.ops_dispute WHERE id='{DISPUTE_IDS['rollback']}';",
         expect_stdout="0")
    step(steps, "T3 no audit row", ADMIN_USER, admin_pw,
         f"SELECT count(*)::text FROM public.ops_audit_entry WHERE id='{AUDIT_IDS['rollback']}';",
         expect_stdout="0")
    step(steps, "T3 no outbox row", ADMIN_USER, admin_pw,
         f"SELECT count(*)::text FROM public.ops_outbox_entry WHERE id='{IDS['rollback']}';",
         expect_stdout="0")

    # --- T4 dedupe: same dedupe_key twice -> one outbox row ---
    dedupe_sql = atomic_sql("p7a:dispute:dedupe:created", IDS["dedupe"],
                            DISPUTE_IDS["dedupe"], AUDIT_IDS["dedupe"], fail=False)
    step(steps, "T4 first insert", APP_USER, app_pw, dedupe_sql)
    # Same outbox dedupe_key (ON CONFLICT DO NOTHING), but distinct business/audit
    # ids so the second dispute row is itself legal. The outbox INSERT is the
    # only part that must dedupe to a single row.
    dedupe2 = dedupe_sql.replace(DISPUTE_IDS["dedupe"], "p7a-dispute-dedupe-2") \
                        .replace(AUDIT_IDS["dedupe"], "p7a-audit-dedupe-2")
    step(steps, "T4 duplicate dedupe_key", APP_USER, app_pw, dedupe2)
    step(steps, "T4 one outbox row", ADMIN_USER, admin_pw,
         "SELECT count(*)::text FROM public.ops_outbox_entry "
         "WHERE dedupe_key='p7a:dispute:dedupe:created';",
         expect_stdout="1")

    # --- T5 least privilege ---
    step(steps, "T5 no DELETE grant", ADMIN_USER, admin_pw,
         "SELECT count(*)::text FROM information_schema.role_table_grants "
         "WHERE grantee='gcos_app' AND privilege_type='DELETE' AND table_schema='public' "
         "AND table_name IN ('ops_dispute','ops_ticket','ops_audit_entry','account_lifecycle');",
         expect_stdout="0")
    step(steps, "T5 no BYPASSRLS/SUPERUSER", ADMIN_USER, admin_pw,
         "SELECT (rolbypassrls OR rolsuper)::text FROM pg_roles WHERE rolname='gcos_app';",
         expect_stdout="false")

    # --- T6/T7 lifecycle FORCE RLS ---
    step(steps, "T6 seed tenant A lifecycle as admin", ADMIN_USER, admin_pw,
         f"INSERT INTO public.account_lifecycle "
         f"(tenant_id,user_id,state) VALUES ('{TENANT_A}','user-a','ACTIVE') "
         f"ON CONFLICT DO NOTHING;")
    step(steps, "T6 FORCE RLS enabled", ADMIN_USER, admin_pw,
         "SELECT (relforcerowsecurity AND relrowsecurity)::text FROM pg_class "
         "WHERE oid='public.account_lifecycle'::regclass;",
         expect_stdout="true")
    step(steps, "T6 cross-tenant read blocked", APP_USER, app_pw,
         f"SELECT count(*)::text FROM public.account_lifecycle WHERE tenant_id='{TENANT_A}';",
         expect_stdout="0")
    step(steps, "T7 tenant context sees own row", APP_USER, app_pw,
         f"BEGIN; SET LOCAL app.tenant_id = '{TENANT_A}'; "
         f"SELECT count(*)::text FROM public.account_lifecycle WHERE tenant_id='{TENANT_A}'; COMMIT;",
         expect_stdout="1")
    step(steps, "T7 platform context sees cross-tenant", APP_USER, app_pw,
         "BEGIN; SET LOCAL app.platform_context = '1'; "
         f"SELECT count(*)::text FROM public.account_lifecycle WHERE tenant_id='{TENANT_A}'; COMMIT;",
         expect_stdout="1")

    # --- T8 restart simulation: read via a fresh psql connection above already ---
    step(steps, "T8 dispute survives new connection", ADMIN_USER, admin_pw,
         f"SELECT status FROM public.ops_dispute WHERE id='{DISPUTE_IDS['commit']}';",
         expect_stdout="OPEN")

    # --- T9 worker claim/mark via 0031 DEFINER + lease fencing ---
    # Use a fresh outbox row so the T2/T4 rows are not consumed.
    step(steps, "T9 seed fence outbox row", ADMIN_USER, admin_pw,
         f"INSERT INTO public.ops_outbox_entry "
         f"(id,dedupe_key,scope,principal_id,type,title,body,source_id,status,attempts,created_at,updated_at) "
         f"VALUES ('{IDS['fence']}','p7a:fence:created','PLATFORM','PLATFORM_SUPPORT',"
         f"'DISPUTE_CREATED','fence','phase7 fencing proof',NULL,'PENDING',0,now(),now()) "
         f"ON CONFLICT (dedupe_key) DO NOTHING;")
    claim = psql(DB, APP_USER, app_pw,
                 f"SELECT public.gcos_ops_outbox_claim('{OWNER_A}', 10, 2000000000000, 300000);")
    steps.append({"step": "T9 worker A claim", "rc": claim.returncode,
                  "stdout": claim.stdout[-800:], "stderr": claim.stderr[-800:]})
    if claim.returncode != 0:
        raise SystemExit(f"T9_CLAIM_FAILED {claim.stderr[-800:]}")
    step(steps, "T9 claim is leased to A", ADMIN_USER, admin_pw,
         f"SELECT count(*)::text FROM public.ops_outbox_entry "
         f"WHERE id='{IDS['fence']}' AND lease_owner='{OWNER_A}';",
         expect_stdout="1")
    step(steps, "T9 stale owner cannot mark", APP_USER, app_pw,
         f"SELECT public.gcos_ops_outbox_mark('{IDS['fence']}','SENT',NULL,3,'{OWNER_B}');",
         expect_rc=1, needle="OPS_OUTBOX_MARK_FENCED")
    step(steps, "T9 row remains claimed", ADMIN_USER, admin_pw,
         f"SELECT status FROM public.ops_outbox_entry WHERE id='{IDS['fence']}';",
         expect_stdout="PENDING")
    step(steps, "T9 rightful owner marks SENT", APP_USER, app_pw,
         f"SELECT public.gcos_ops_outbox_mark('{IDS['fence']}','SENT',NULL,3,'{OWNER_A}');")
    step(steps, "T9 row is SENT", ADMIN_USER, admin_pw,
         f"SELECT status FROM public.ops_outbox_entry WHERE id='{IDS['fence']}';",
         expect_stdout="SENT")

    # --- T10 migration DOWN: drops only Phase 7 tables; non-empty data loss is expected ---
    r = psql(DB, ADMIN_USER, admin_pw, down_sql)
    steps.append({"step": "T10 migration 0032 DOWN", "rc": r.returncode,
                  "stdout": r.stdout[-1200:], "stderr": r.stderr[-1200:]})
    if r.returncode != 0:
        raise SystemExit(f"T10_DOWN_FAILED {r.stderr[-800:]}")
    step(steps, "T10 Phase 7 tables dropped", ADMIN_USER, admin_pw,
         "SELECT count(*)::text FROM pg_tables WHERE schemaname='public' AND tablename IN "
         "('ops_dispute','ops_dispute_evidence','ops_ticket','ops_ticket_reply',"
         "'ops_notification','ops_audit_entry','account_lifecycle','account_lifecycle_audit');",
         expect_stdout="0")
    step(steps, "T10 0031 outbox retained", ADMIN_USER, admin_pw,
         "SELECT to_regclass('public.ops_outbox_entry') IS NOT NULL::text;",
         expect_stdout="true")
    r = psql(DB, ADMIN_USER, admin_pw, up_sql)
    steps.append({"step": "T10 migration 0032 UP again", "rc": r.returncode,
                  "stdout": r.stdout[-1200:], "stderr": r.stderr[-1200:]})
    if r.returncode != 0:
        raise SystemExit(f"T10_UP2_FAILED {r.stderr[-800:]}")

    evidence["result"] = "PASS"
    evidence["step_count"] = len(steps)
    out = HERE / "P7_A_OPS_ATOMIC_PG16.evidence.json"
    out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"PHASE7_A_PG16: PASS steps={len(steps)} evidence={out.name}")


if __name__ == "__main__":
    main()
