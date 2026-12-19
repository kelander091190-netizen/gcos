#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 4 P0-C public catalog defense-in-depth PG16 runtime evidence.

Target: dedicated isolated databases on gcos-mvp05-s2-pg16-test only.
No production target, no real provider, no external network, no credentials in output.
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
DB = "gcos_phase4_p0_c_catalog_pg16_rt_001"
FAIL_DB = "gcos_phase4_p0_c_failclosed_pg16_rt_001"

POLICY_TABLE = "product_category_policy"
JOIN_SQL = (
    "JOIN product_category_policy pcp\n"
    "       ON pcp.category_code = lower(trim(product.category))\n"
    "      AND pcp.status IN ('allowed', 'restricted')"
)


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


def must(dbname: str, user: str, password: str, sql: str, label: str, steps: list) -> str:
    r = psql(dbname, user, password, sql)
    steps.append({
        "step": label,
        "returncode": r.returncode,
        "stdout_tail": r.stdout[-1000:],
        "stderr_tail": r.stderr[-1000:],
    })
    if r.returncode != 0:
        raise SystemExit(f"SQL_FAILED_{label}: {r.stderr[-500:]}")
    return r.stdout.strip()


def ensure_db(admin_pw: str, name: str, template: str) -> str:
    exists = psql("postgres", ADMIN_USER, admin_pw,
                  f"SELECT 1 FROM pg_database WHERE datname='{name}'").stdout.strip()
    if exists == "1":
        return "EXISTING"
    r = psql("postgres", ADMIN_USER, admin_pw,
             f'CREATE DATABASE "{name}" TEMPLATE "{template}"')
    if r.returncode != 0:
        raise SystemExit(f"CREATE_DATABASE_FAILED_{name}: {r.stderr[-500:]}")
    return "CREATED"


def ulid(prefix: str, n: int) -> str:
    # 7-char prefix + 19 zero-padded digits = 26-char valid ULID alphabet.
    return f"{prefix}{n:019d}"


def public_list_sql(tenant_id: str, store_id: str) -> str:
    return f"""
BEGIN;
SET LOCAL app.tenant_id = '{tenant_id}';
SELECT COALESCE(string_agg(v.id, ',' ORDER BY v.created_at DESC), '') FROM (
  SELECT product.id, product.created_at
    FROM product
   {JOIN_SQL}
   WHERE product.tenant_id='{tenant_id}' AND product.store_id='{store_id}'
     AND product.status='active' AND product.type='digital'
) v;
COMMIT;
"""


def detail_sql(tenant_id: str, store_id: str, product_id: str) -> str:
    return f"""
BEGIN;
SET LOCAL app.tenant_id = '{tenant_id}';
SELECT count(*) FROM product
 {JOIN_SQL}
 WHERE product.id='{product_id}' AND product.tenant_id='{tenant_id}'
   AND product.store_id='{store_id}' AND product.status='active'
   AND product.type='digital';
COMMIT;
"""


def main() -> None:
    assert DB.startswith("gcos_phase4_") and FAIL_DB.startswith("gcos_phase4_")
    assert "prod" not in DB and "prod" not in FAIL_DB
    values = env()
    admin_pw, app_pw = values["POSTGRES_PASSWORD"], values["APP_PASSWORD"]
    steps: list[dict[str, object]] = []

    db_state = ensure_db(admin_pw, DB, TEMPLATE_DB)
    fail_db_state = ensure_db(admin_pw, FAIL_DB, DB)

    context = must(
        DB, ADMIN_USER, admin_pw,
        """SELECT t.id || '|' || s.id
             FROM tenant t JOIN store s ON s.tenant_id=t.id
            WHERE t.status='active' AND s.is_public=TRUE AND s.deleted_at IS NULL
            ORDER BY t.id, s.id LIMIT 1""",
        "P0C-01 select isolated active tenant/public store", steps,
    )
    if "|" not in context:
        raise SystemExit("NO_ACTIVE_TENANT_PUBLIC_STORE")
    tenant_id, store_id = context.split("|", 1)

    actor = ulid("01M95R2", 999)
    ids = {name: ulid("01M95R3", i) for i, name in enumerate([
        "allowed", "restricted", "prohibited", "review", "unknown", "missing"
    ], start=1)}
    categories = {
        "allowed": "'  ALLOWED-CAT  '",
        "restricted": "'restricted-cat'",
        "prohibited": "'prohibited-cat'",
        "review": "'review-cat'",
        "unknown": "'unknown-cat'",
        "missing": "NULL",
    }
    policy_rows = [
        ("allowed-cat", "allowed"),
        ("restricted-cat", "restricted"),
        ("prohibited-cat", "prohibited"),
        ("review-cat", "review_required"),
    ]
    policy_values = ",".join(
        f"('{code}','{status}','P0C-1','phase4 test','{actor}',now())"
        for code, status in policy_rows
    )
    product_values = ",".join(
        f"('{pid}','{tenant_id}','{store_id}','{name}','P0-C {name}',NULL,NULL,"
        f"{categories[name]},1000,'USD','digital','active',now(),now())"
        for name, pid in ids.items()
    )
    seed_sql = f"""
BEGIN;
DELETE FROM product WHERE id IN ({','.join("'" + v + "'" for v in ids.values())});
INSERT INTO {POLICY_TABLE}(category_code,status,policy_version,reason,updated_by,updated_at)
VALUES {policy_values}
ON CONFLICT (category_code) DO UPDATE SET status=EXCLUDED.status,
  policy_version=EXCLUDED.policy_version, reason=EXCLUDED.reason,
  updated_by=EXCLUDED.updated_by, updated_at=now();
INSERT INTO product(id,tenant_id,store_id,name,description,cover_file_id,digital_file_id,
                    category,amount_minor,pricing_currency,type,status,created_at,updated_at)
VALUES {product_values};
COMMIT;
"""
    must(DB, ADMIN_USER, admin_pw, seed_sql, "P0C-02 seed policy and abnormal products", steps)

    listed = must(DB, APP_USER, app_pw, public_list_sql(tenant_id, store_id),
                  "P0C-03 app identity public list query", steps)
    listed_ids = [x for x in listed.split(",") if x]
    expected_visible = sorted([ids["allowed"], ids["restricted"]])
    hidden = sorted([ids["prohibited"], ids["review"], ids["unknown"], ids["missing"]])
    missing_visible = [x for x in expected_visible if x not in listed_ids]
    leaked_hidden = [x for x in hidden if x in listed_ids]
    if missing_visible or leaked_hidden:
        raise SystemExit(
            f"PUBLIC_LIST_UNEXPECTED missing_visible={missing_visible} leaked_hidden={leaked_hidden}"
        )

    for name in ("allowed", "restricted"):
        n = must(DB, APP_USER, app_pw, detail_sql(tenant_id, store_id, ids[name]),
                 f"P0C-04 detail visible {name}", steps)
        if n.strip() != "1":
            raise SystemExit(f"DETAIL_NOT_VISIBLE_{name.upper()}")
    for name in ("prohibited", "review", "unknown", "missing"):
        n = must(DB, APP_USER, app_pw, detail_sql(tenant_id, store_id, ids[name]),
                 f"P0C-05 detail hidden {name}", steps)
        if n.strip() != "0":
            raise SystemExit(f"DETAIL_NOT_HIDDEN_{name.upper()}")

    must(FAIL_DB, ADMIN_USER, admin_pw, f"DROP TABLE IF EXISTS public.{POLICY_TABLE} CASCADE;",
         "P0C-06 fail-closed clone drops policy table", steps)
    r = psql(FAIL_DB, APP_USER, app_pw, public_list_sql(tenant_id, store_id))
    fail_closed = r.returncode != 0 and POLICY_TABLE in r.stderr
    steps.append({
        "step": "P0C-07 policy table absent => public list fails closed",
        "returncode": r.returncode,
        "stdout_tail": r.stdout[-1000:],
        "stderr_tail": r.stderr[-1000:],
        "expected": "non-zero and product_category_policy missing error",
    })
    if not fail_closed:
        raise SystemExit("FAIL_CLOSED_NOT_OBSERVED")

    order_service = ROOT / "apps/api/src/order/order.service.ts"
    source_hash = hashlib.sha256(order_service.read_bytes()).hexdigest()
    evidence = {
        "task": "GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001",
        "workstream": "P0-C",
        "status": "PASS",
        "container": CONTAINER,
        "database": DB,
        "fail_closed_database": FAIL_DB,
        "database_states": {"primary": db_state, "fail_closed_clone": fail_db_state},
        "tenant_id": tenant_id,
        "store_id": store_id,
        "product_ids": ids,
        "visible_public_ids": listed_ids,
        "expected_visible_ids": expected_visible,
        "restricted_behaviour": "PRESERVED_VISIBLE",
        "source_hash_order_service": source_hash,
        "join_sql": JOIN_SQL,
        "steps": steps,
    }
    out = HERE / "P0_C_PUBLIC_CATALOG_PG16_EVIDENCE.json"
    out.write_text(json.dumps(evidence, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"P0C_PG16_RUNTIME_PASS steps={len(steps)} evidence={out.name}")


if __name__ == "__main__":
    main()
