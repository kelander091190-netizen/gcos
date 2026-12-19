#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Migration 0030 isolated PG16 Up/Down/Up lifecycle executor (docker psql).

Task: GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-2-IMPLEMENTATION-001 (§3).
Target: a DEDICATED isolated database gcos_phase2_0030_pg16_rt_001 on the local
PG16 test container gcos-mvp05-s2-pg16-test (127.0.0.1:55432, gcos_test_admin).
The target DB name is asserted explicitly; no production target is reachable.
0030 is applied ONLY to this dedicated DB. 0001-0029 are NOT executed here;
the base schema is cloned from an existing ISOLATED template DB.
0031 remains FILE CREATION ONLY and is NOT executed.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
DB = "gcos_phase2_0030_pg16_rt_001"
TEMPLATE = "gcos_phase3_1_e_mock_binding_pg16_rt_001"
ADMIN_USER = "gcos_test_admin"
APP_USER = "gcos_app"
CONTAINER = "gcos-mvp05-s2-pg16-test"
UP_FILE = ROOT / "infrastructure/db/0030_auth_onboarding_security.sql"
DOWN_FILE = ROOT / "infrastructure/db/0030_auth_onboarding_security.down.sql"
EVIDENCE = HERE / "EXECUTION_EVIDENCE.json"


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def password(key: str) -> str:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            values[k.strip()] = v.strip()
    return values[key]


def gate() -> None:
    if os.environ.get("GCOS_PHASE2_0030_AUTHORIZED") != "1":
        raise SystemExit("PHASE2_0030_EXECUTION_NOT_AUTHORIZED")
    if not DB.startswith("gcos_phase2_") or "prod" in DB:
        raise SystemExit("PHASE2_0030_TARGET_NOT_ISOLATED")


def psql(dbname: str, sql: str, pw: str, tuples_only: bool = True) -> subprocess.CompletedProcess:
    cmd = ["docker", "exec", "-e", f"PGPASSWORD={pw}", CONTAINER,
           "psql", "-v", "ON_ERROR_STOP=1", "-U", ADMIN_USER, "-d", dbname,
           "-X", "-q"]
    if tuples_only:
        cmd.append("-tAc")
    else:
        cmd.append("-f")
        cmd.append("-")  # placeholder; handled below
    if tuples_only:
        cmd.append(sql)
        return subprocess.run(cmd, capture_output=True, text=True, timeout=60)
    # DDL via stdin (no -c) to avoid shell/arg length limits.
    cmd = ["docker", "exec", "-i", "-e", f"PGPASSWORD={pw}", CONTAINER,
           "psql", "-v", "ON_ERROR_STOP=1", "-U", ADMIN_USER, "-d", dbname, "-X", "-q"]
    return subprocess.run(cmd, input=sql, capture_output=True, text=True, timeout=120)


def run_sql(sql: str, dbname: str, pw: str, label: str, steps: list) -> None:
    r = psql(dbname, sql, pw, tuples_only=False)
    steps.append({"step": label, "returncode": r.returncode,
                  "stdout_tail": r.stdout[-500:], "stderr_tail": r.stderr[-1000:]})
    if r.returncode != 0:
        raise SystemExit(f"SQL_FAILED_{label}: {r.stderr[-400:]}")


def query(dbname: str, sql: str, pw: str) -> str:
    r = psql(dbname, sql, pw, tuples_only=True)
    if r.returncode != 0:
        raise SystemExit(f"QUERY_FAILED: {r.stderr[-300:]}")
    return r.stdout.strip()


def snapshot(dbname: str, pw: str) -> dict:
    tables = {}
    for name in ["email_verification_token", "password_reset_token", "mfa_enrollment",
                 "mfa_recovery_code", "auth_security_event", "merchant_onboarding",
                 "merchant_onboarding_event", "provider_onboarding_status",
                 "product_category_policy"]:
        v = query(dbname,
                  f"SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='{name}'",
                  pw)
        tables[name] = v == "1"
    cols = {}
    for name, col in [("app_user", "consent_tos_version"),
                      ("app_user", "failed_login_attempts"),
                      ("app_session", "refresh_token_hash")]:
        v = query(dbname,
                  f"SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='{name}' AND column_name='{col}'",
                  pw)
        cols[f"{name}.{col}"] = v == "1"
    rls = {}
    for name in ["merchant_onboarding", "merchant_onboarding_event",
                 "provider_onboarding_status"]:
        v = query(dbname,
                  f"SELECT relrowsecurity || '/' || relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.{name}')",
                  pw)
        rls[name] = v or None
    return {"tables": tables, "columns": cols, "rls": rls}


def main() -> int:
    gate()
    evidence: dict = {
        "task": "GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-2-IMPLEMENTATION-001",
        "target_db": DB, "container": CONTAINER, "admin_user": ADMIN_USER,
        "up_sha256": sha256_file(UP_FILE), "down_sha256": sha256_file(DOWN_FILE),
        "started_at": datetime.now(timezone.utc).isoformat(), "steps": [],
        "authorization": "Founder approved in task book §3; GCOS_PHASE2_0030_AUTHORIZED=1 gate",
    }
    pw = password("POSTGRES_PASSWORD")
    # 1) Admin identity assertion.
    ident = query("postgres", "SELECT current_database() || '|' || current_user", pw)
    evidence["admin_identity"] = ident
    if ident != f"postgres|{ADMIN_USER}":
        raise SystemExit("ADMIN_IDENTITY_MISMATCH")
    # 2) Dedicated DB from isolated template (no 0001-0029 execution).
    exists = query("postgres", f"SELECT count(*) FROM pg_database WHERE datname='{DB}'", pw)
    if exists == "1":
        run_sql(f'DROP DATABASE IF EXISTS "{DB}";', "postgres", pw,
                "drop_prior_dedicated_db", evidence["steps"])
    t_exists = query("postgres", f"SELECT count(*) FROM pg_database WHERE datname='{TEMPLATE}'", pw)
    if t_exists != "1":
        raise SystemExit("TEMPLATE_DB_MISSING")
    run_sql(f'CREATE DATABASE "{DB}" TEMPLATE "{TEMPLATE}";', "postgres", pw,
            "create_dedicated_db_from_isolated_template", evidence["steps"])
    run_sql(f'GRANT ALL ON DATABASE "{DB}" TO "{APP_USER}";', "postgres", pw,
            "grant_app", evidence["steps"])
    # 3) Pre-state assertion: 0030 tables must not exist.
    evidence["before_up"] = snapshot(DB, pw)
    if any(evidence["before_up"]["tables"].values()):
        raise SystemExit("0030_TABLES_ALREADY_PRESENT_IN_TEMPLATE")
    # 4) 0030 UP with recorded SHA.
    run_sql(UP_FILE.read_text(encoding="utf-8"), DB, pw, "0030_UP", evidence["steps"])
    evidence["after_up"] = snapshot(DB, pw)
    # 5) 0030 DOWN (empty tables => should succeed).
    run_sql(DOWN_FILE.read_text(encoding="utf-8"), DB, pw, "0030_DOWN", evidence["steps"])
    evidence["after_down"] = snapshot(DB, pw)
    # 6) 0030 UP again (repeatability).
    run_sql(UP_FILE.read_text(encoding="utf-8"), DB, pw, "0030_UP_AGAIN", evidence["steps"])
    evidence["after_up_again"] = snapshot(DB, pw)

    keys = ["email_verification_token", "auth_security_event", "merchant_onboarding"]
    evidence["result"] = "UP_DOWN_UP_PASS" if all(
        evidence["after_up"]["tables"][k]
        and not evidence["after_down"]["tables"][k]
        and evidence["after_up_again"]["tables"][k]
        for k in keys
    ) else "STRUCTURE_MISMATCH"
    evidence["finished_at"] = datetime.now(timezone.utc).isoformat()
    EVIDENCE.write_text(json.dumps(evidence, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"result": evidence["result"], "target_db": DB,
                      "evidence": str(EVIDENCE)}, ensure_ascii=False))
    return 0 if evidence["result"] == "UP_DOWN_UP_PASS" else 1


if __name__ == "__main__":
    sys.exit(main())
