#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 4 P0-B reconciliation platform scope isolated PG16 acceptance."""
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
DB = "gcos_phase4_p0_b_reconciliation_pg16_rt_001"

ULID_CHARS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def ulid(seed: str) -> str:
    h = hashlib.sha256(seed.encode()).digest()
    return "".join(ULID_CHARS[h[i % len(h)] % 32] for i in range(26))


def env() -> dict[str, str]:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            values[k.strip()] = v.strip()
    return values


def psql(db: str, user: str, password: str, sql: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", "exec", "-e", f"PGPASSWORD={password}", CONTAINER,
         "psql", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db, "-X", "-q", "-tAc", sql],
        text=True, capture_output=True, timeout=120,
    )


def must(db: str, user: str, password: str, sql: str, label: str, steps: list) -> str:
    r = psql(db, user, password, sql)
    steps.append({"step": label, "returncode": r.returncode,
                  "stdout_tail": r.stdout[-1500:], "stderr_tail": r.stderr[-1500:]})
    if r.returncode != 0:
        raise SystemExit(f"SQL_FAILED_{label}: {r.stderr[-700:]}")
    return r.stdout.strip()


def app_call(app_pw: str, guc: str, sql: str, label: str, steps: list) -> str:
    return must(DB, APP_USER, app_pw, f"BEGIN; SET LOCAL {guc}; {sql} COMMIT;", label, steps)


def expect_error(app_pw: str, guc: str, sql: str, needle: str, label: str, steps: list) -> str:
    r = psql(DB, APP_USER, app_pw, f"BEGIN; SET LOCAL {guc}; {sql} COMMIT;")
    stderr = r.stderr
    ok = r.returncode != 0 and needle in stderr
    steps.append({"step": label, "returncode": r.returncode,
                  "stdout_tail": r.stdout[-1000:], "stderr_tail": stderr[-1500:],
                  "expected_needle": needle})
    if not ok:
        raise SystemExit(f"EXPECTED_ERROR_NOT_OBSERVED_{label}: needle={needle}")
    return stderr[-1000:]


def json_lit(payload: dict) -> str:
    return "'" + json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("'", "''") + "'"


def main() -> None:
    assert DB.startswith("gcos_phase4_") and "prod" not in DB
    values = env()
    admin_pw, app_pw = values["POSTGRES_PASSWORD"], values["APP_PASSWORD"]
    steps: list[dict[str, object]] = []

    exists = psql("postgres", ADMIN_USER, admin_pw,
                  f"SELECT 1 FROM pg_database WHERE datname='{DB}'").stdout.strip()
    if exists != "1":
        r = psql("postgres", ADMIN_USER, admin_pw, f'CREATE DATABASE "{DB}" TEMPLATE "{TEMPLATE_DB}"')
        if r.returncode != 0:
            raise SystemExit(f"CREATE_DATABASE_FAILED: {r.stderr[-500:]}")

    must(DB, ADMIN_USER, admin_pw,
         "REVOKE gcos_financial_platform_reader FROM gcos_app;",
         "P0B-00 isolated revoke inherited platform grant for fail-closed baseline", steps)

    platform_before = app_call(app_pw, "app.financial_platform='1'",
                               "SELECT public.gcos_financial_platform_visible();",
                               "P0B-01 platform context before grant", steps)
    if platform_before != "f":
        raise SystemExit("PLATFORM_VISIBLE_BEFORE_GRANT_UNEXPECTED")

    case_id = ulid("p0b-platform-case")
    tenant_case = ulid("p0b-tenant-case")
    source_event = must(DB, ADMIN_USER, admin_pw,
                        "SELECT event_id::text FROM public.financial_event ORDER BY event_id LIMIT 1",
                        "P0B-02a select isolated financial event", steps)
    if not source_event:
        raise SystemExit("NO_FINANCIAL_EVENT")
    tenant_id = must(DB, ADMIN_USER, admin_pw,
                     "SELECT id FROM public.tenant WHERE status='active' AND deleted_at IS NULL ORDER BY id LIMIT 1",
                     "P0B-02 select isolated tenant", steps)
    if not tenant_id:
        raise SystemExit("NO_ACTIVE_TENANT")

    expect_error(app_pw, "app.financial_platform='1'",
                 f"SELECT public.gcos_financial_open_reconciliation({json_lit({}) }::jsonb);",
                 "FINANCIAL_PLATFORM_CONTEXT_REQUIRED",
                 "P0B-03 malformed platform case fail-closed before grant", steps)

    platform_payload = {
        "caseId": case_id,
        "ownerScope": "PLATFORM",
        "tenantId": None,
        "sourceEventId": source_event,
        "expectedMinor": 1000,
        "actualMinor": 700,
        "differenceMinor": 300,
        "currency": "USD",
        "reasonCode": "P0B_PLATFORM_DIFFERENCE",
        "evidenceRefs": ["p0b-settlement-evidence-001"],
    }
    expect_error(app_pw, "app.financial_platform='1'",
                 f"SELECT public.gcos_financial_open_reconciliation({json_lit(platform_payload)}::jsonb);",
                 "FINANCIAL_PLATFORM_CONTEXT_REQUIRED",
                 "P0B-04 platform open fail-closed before grant", steps)

    must(DB, ADMIN_USER, admin_pw,
         "GRANT gcos_financial_platform_reader TO gcos_app;",
         "P0B-05 isolated grant platform reader to app", steps)
    platform_after = app_call(app_pw, "app.financial_platform='1'",
                              "SELECT public.gcos_financial_platform_visible();",
                              "P0B-06 platform context after grant", steps)
    if platform_after != "t":
        raise SystemExit("PLATFORM_VISIBLE_AFTER_GRANT_UNEXPECTED")

    opened = app_call(app_pw, "app.financial_platform='1'",
                      f"SELECT public.gcos_financial_open_reconciliation({json_lit(platform_payload)}::jsonb);",
                      "P0B-07 platform scope open case", steps)
    if opened != case_id:
        raise SystemExit(f"PLATFORM_CASE_ID_MISMATCH {opened}")

    row = must(DB, ADMIN_USER, admin_pw,
               f"SELECT owner_scope || '|' || COALESCE(tenant_id::text,'NULL') || '|' || status || '|' || difference_minor::text || '|' || COALESCE(source_event_id::text,'NULL') FROM public.reconciliation_case WHERE case_id='{case_id}'",
               "P0B-08 platform case row", steps)
    if row != "PLATFORM|NULL|OPEN|300|" + source_event:
        raise SystemExit(f"PLATFORM_CASE_ROW_UNEXPECTED {row}")

    bad_tenant_payload = dict(platform_payload)
    bad_tenant_payload["caseId"] = ulid("p0b-platform-bad-tenant")
    bad_tenant_payload["tenantId"] = tenant_id
    expect_error(app_pw, "app.financial_platform='1'",
                 f"SELECT public.gcos_financial_open_reconciliation({json_lit(bad_tenant_payload)}::jsonb);",
                 "FINANCIAL_PLATFORM_TENANT_NOT_NULL",
                 "P0B-09 platform case with tenantId rejected", steps)

    expect_error(app_pw, "app.financial_platform='1'",
                 "SELECT count(*) FROM public.reconciliation_case;",
                 "permission denied",
                 "P0B-10 app direct reconciliation read denied", steps)

    tenant_payload = {
        "caseId": tenant_case,
        "ownerScope": "TENANT",
        "tenantId": tenant_id,
        "expectedMinor": 500,
        "actualMinor": 200,
        "differenceMinor": 300,
        "currency": "USD",
        "reasonCode": "P0B_TENANT_DIFFERENCE",
        "evidenceRefs": ["p0b-tenant-evidence-001"],
    }
    expect_error(app_pw, "app.tenant_id=''",
                 f"SELECT public.gcos_financial_open_reconciliation({json_lit(tenant_payload)}::jsonb);",
                 "FINANCIAL_TENANT_MISMATCH",
                 "P0B-11 tenant scope without context rejected", steps)

    tenant_opened = app_call(app_pw, f"app.tenant_id='{tenant_id}'",
                             f"SELECT public.gcos_financial_open_reconciliation({json_lit(tenant_payload)}::jsonb);",
                             "P0B-12 tenant scope open case", steps)
    if tenant_opened != tenant_case:
        raise SystemExit("TENANT_CASE_ID_MISMATCH")

    evidence = {
        "task": "GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001",
        "workstream": "P0-B",
        "status": "PASS",
        "database": DB,
        "template_database": TEMPLATE_DB,
        "isolated_grant": "GRANT gcos_financial_platform_reader TO gcos_app",
        "tenant_id": tenant_id,
        "platform_case_id": case_id,
        "tenant_case_id": tenant_case,
        "platform_case_row": row,
        "steps": steps,
        "boundary": "Isolated PG16 only; no historical ledger mutation; no production role grant",
    }
    out = HERE / "P0_B_RECONCILIATION_PLATFORM_SCOPE_EVIDENCE.json"
    out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"P0B_PLATFORM_SCOPE_PASS steps={len(steps)} evidence={out.name}")


if __name__ == "__main__":
    main()
