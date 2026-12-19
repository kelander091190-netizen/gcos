from __future__ import annotations

import csv
import hashlib
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg2

OUT = Path(__file__).resolve().parent
EVIDENCE = OUT / "evidence"
EVIDENCE.mkdir(exist_ok=True)
OUTPUT_SUFFIX = "_V2"

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")

TARGET_DB = "gcos_mvp05_s2_test"
TARGET_HOST = "127.0.0.1"
TARGET_PORT = 55432
TARGET_ADMIN_USER = "gcos_test_admin"
TARGET_APP_USER = "gcos_app"
TARGET_DB_OID = 16385
SSLMODE = "prefer"
ADMIN_APP_NAME = "gcos-cart-integration-preflight-admin"
APP_APP_NAME = "gcos-cart-integration-preflight-app"

EXPECTED_MIGRATION_SHA = {
    "infrastructure/db/0014_cart.sql": "5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97",
    "infrastructure/db/0014_cart.down.sql": "16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4",
    "infrastructure/db/0014a_cart_guard_fix.sql": "adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed",
    "infrastructure/db/0014a_cart_guard_fix.down.sql": "101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107",
    "infrastructure/db/postgres_migration_ledger_control.sql": "c336f18a275dcdd24eac679100c7b2c4a5881f605f08b43ce3efb9f15d066dfa",
}

TRACKED_BASELINE_FILES = [
    "apps/api/src/cart/cart.module.ts",
    "apps/api/src/cart/cart.postgres.ts",
    "apps/api/src/cart/cart.postgres.integration.harness.ts",
    "apps/api/src/cart/cart.postgres.integration.test.ts",
    "apps/api/src/cart/cart.postgres.integration.harness.test.ts",
    "apps/api/src/cart/cart.postgres.test.ts",
    "apps/api/src/cart/cart.service.ts",
    "apps/api/src/db/database.module.ts",
    "apps/api/src/db/test-db.config.ts",
    "apps/api/src/db/test-db.config.test.ts",
    "infrastructure/db/0014_cart.sql",
    "infrastructure/db/0014_cart.down.sql",
    "infrastructure/db/0014a_cart_guard_fix.sql",
    "infrastructure/db/0014a_cart_guard_fix.down.sql",
    "infrastructure/db/postgres_migration_ledger_control.sql",
]


def now_iso() -> str:
    return datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")


def split_hash(value: str) -> tuple[str, str]:
    value = value.lower()
    return value[:32], value[32:]


def load_env_values() -> dict[str, str]:
    values: dict[str, str] = {}
    for raw in ENV_FILE.read_text(encoding="utf-8-sig").splitlines():
        if not raw or raw.startswith("#") or "=" not in raw:
            continue
        key, value = raw.split("=", 1)
        values[key.strip()] = value.rstrip("\r\n")
    for key in ("POSTGRES_PASSWORD", "APP_PASSWORD"):
        if not values.get(key):
            raise RuntimeError("CREDENTIAL_KEY_MISSING")
    return values


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_baseline_csv() -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    csv_path = EVIDENCE / f"FROZEN_SHA_PRECHECK{OUTPUT_SUFFIX}.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(
            [
                "item",
                "relative_path",
                "current_first32",
                "current_last32",
                "expected_first32",
                "expected_last32",
                "result",
            ]
        )
        for index, rel in enumerate(TRACKED_BASELINE_FILES, start=1):
            digest = sha256_file(WORKSPACE / rel)
            first, last = split_hash(digest)
            expected = EXPECTED_MIGRATION_SHA.get(rel)
            if expected is None:
                result = "BASELINE_RECORDED"
                exp_first, exp_last = "", ""
            else:
                exp_first, exp_last = split_hash(expected)
                result = "MATCH" if digest == expected else "MISMATCH"
            writer.writerow(
                [
                    f"F{index:02d}",
                    rel,
                    first,
                    last,
                    exp_first,
                    exp_last,
                    result,
                ]
            )
            rows.append(
                {
                    "relative_path": rel,
                    "current_first32": first,
                    "current_last32": last,
                    "expected_first32": exp_first,
                    "expected_last32": exp_last,
                    "result": result,
                }
            )
    return rows


def safe_value(value: object) -> str:
    if value is None:
        return "NULL"
    return str(value)


def admin_checks() -> dict[str, object]:
    values = load_env_values()
    conn = psycopg2.connect(
        host=TARGET_HOST,
        port=TARGET_PORT,
        dbname=TARGET_DB,
        user=TARGET_ADMIN_USER,
        password=values["POSTGRES_PASSWORD"],
        application_name=ADMIN_APP_NAME,
        connect_timeout=10,
        sslmode=SSLMODE,
        options="-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=5000",
    )
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT current_user, session_user, current_database(), version(),
                       current_setting('server_version_num')::int,
                       pg_is_in_recovery(), current_setting('transaction_read_only')::boolean,
                       inet_server_addr()::text, inet_server_port(),
                       inet_client_addr()::text, current_setting('ssl'),
                       current_setting('application_name')
                """
            )
            row = cur.fetchone()
            identity = {
                "current_user": safe_value(row[0]),
                "session_user": safe_value(row[1]),
                "current_database": safe_value(row[2]),
                "server_version": safe_value(row[3]),
                "server_version_num": int(row[4]),
                "in_recovery": bool(row[5]),
                "transaction_read_only": bool(row[6]),
                "server_addr": safe_value(row[7]),
                "server_port": int(row[8]),
                "client_addr": safe_value(row[9]),
                "ssl_setting": safe_value(row[10]),
                "application_name": safe_value(row[11]),
            }
            if (
                identity["current_user"] != TARGET_ADMIN_USER
                or identity["current_database"] != TARGET_DB
                or identity["in_recovery"]
                or not identity["transaction_read_only"]
            ):
                raise RuntimeError("ADMIN_IDENTITY_ASSERTION_FAILED")

            cur.execute(
                "SELECT oid FROM pg_database WHERE datname = %s",
                (TARGET_DB,),
            )
            oid_row = cur.fetchone()
            oid = int(oid_row[0]) if oid_row else None
            if oid != TARGET_DB_OID:
                raise RuntimeError("DATABASE_OID_ASSERTION_FAILED")

            cur.execute(
                """
                SELECT
                  to_regclass('public.cart') IS NOT NULL,
                  to_regclass('public.cart_item') IS NOT NULL,
                  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                    WHERE n.nspname='public' AND c.relkind IN ('r','p')),
                  (SELECT count(*) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
                    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'),
                  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                    WHERE n.nspname='public' AND c.relrowsecurity),
                  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                    WHERE n.nspname='public' AND c.relforcerowsecurity),
                  (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
                    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public')
                """
            )
            struct_row = cur.fetchone()
            structure = {
                "cart_exists": bool(struct_row[0]),
                "cart_item_exists": bool(struct_row[1]),
                "public_table_count": int(struct_row[2]),
                "public_constraint_count": int(struct_row[3]),
                "public_rls_table_count": int(struct_row[4]),
                "public_force_rls_table_count": int(struct_row[5]),
                "public_policy_count": int(struct_row[6]),
            }
            if not structure["cart_exists"] or not structure["cart_item_exists"]:
                raise RuntimeError("CART_OBJECTS_MISSING")

            cur.execute(
                """
                SELECT rolname, rolsuper, rolbypassrls, rolcanlogin, rolconnlimit
                FROM pg_roles WHERE rolname = %s
                """,
                (TARGET_APP_USER,),
            )
            role_row = cur.fetchone()
            if role_row is None:
                raise RuntimeError("APP_ROLE_MISSING")
            app_role = {
                "rolname": safe_value(role_row[0]),
                "rolsuper": bool(role_row[1]),
                "rolbypassrls": bool(role_row[2]),
                "rolcanlogin": bool(role_row[3]),
                "rolconnlimit": int(role_row[4]),
            }
        conn.rollback()
        return {
            "identity": identity,
            "database_oid": oid,
            "structure": structure,
            "app_role": app_role,
            "transaction_end": "ROLLBACK",
        }
    finally:
        conn.close()


def app_auth_check() -> dict[str, object]:
    values = load_env_values()
    conn = psycopg2.connect(
        host=TARGET_HOST,
        port=TARGET_PORT,
        dbname=TARGET_DB,
        user=TARGET_APP_USER,
        password=values["APP_PASSWORD"],
        application_name=APP_APP_NAME,
        connect_timeout=10,
        sslmode=SSLMODE,
        options="-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=5000",
    )
    try:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT current_user, session_user, current_database(),
                       inet_server_addr()::text, inet_server_port(), current_setting('ssl'),
                       current_setting('application_name'), pg_is_in_recovery()
                """
            )
            row = cur.fetchone()
            result = {
                "current_user": safe_value(row[0]),
                "session_user": safe_value(row[1]),
                "current_database": safe_value(row[2]),
                "server_addr": safe_value(row[3]),
                "server_port": int(row[4]),
                "ssl_setting": safe_value(row[5]),
                "application_name": safe_value(row[6]),
                "in_recovery": bool(row[7]),
            }
            if (
                result["current_user"] != TARGET_APP_USER
                or result["current_database"] != TARGET_DB
                or result["application_name"] != APP_APP_NAME
                or result["in_recovery"]
            ):
                raise RuntimeError("APP_AUTH_IDENTITY_ASSERTION_FAILED")
        conn.rollback()
        result["transaction_end"] = "ROLLBACK"
        result["five_tuple"] = {
            "host": TARGET_HOST,
            "port": str(TARGET_PORT),
            "dbname": TARGET_DB,
            "user": TARGET_APP_USER,
            "sslmode": SSLMODE,
        }
        return result
    finally:
        conn.close()


def main() -> int:
    started = now_iso()
    meta = [
        "GCOS CART POSTGRES INTEGRATION PREFLIGHT 002",
        f"STARTED: {started}",
        f"TARGET: {TARGET_HOST}:{TARGET_PORT}/{TARGET_DB}",
        "PASSWORD_SOURCE: <USER_HOME>/.gcos_pg16_env/db.env keys POSTGRES_PASSWORD, APP_PASSWORD",
        "PASSWORD_VALUE_PRINTED: NO",
        "CONNECTION_STRING_PRINTED: NO",
        "SECRET_FIELDS_QUERIED: NO",
        "EXCEPTION_TEXT_PRINTED: NO",
    ]
    result: dict[str, object] = {"started": started, "status": "STOP"}
    try:
        baseline = write_baseline_csv()
        result["frozen_sha"] = baseline
        migrations_ok = all(
            row["result"] in ("MATCH", "BASELINE_RECORDED") for row in baseline
        )
        if not migrations_ok:
            raise RuntimeError("MIGRATION_SHA_PRECHECK_FAILED")
        result["admin_checks"] = admin_checks()
        result["app_auth"] = app_auth_check()
        result["status"] = "PASS"
        meta.append("FROZEN_SHA_PRECHECK: PASS")
        meta.append("ADMIN_IDENTITY_ASSERTION: PASS")
        meta.append("DATABASE_OID_ASSERTION: PASS")
        meta.append("CART_OBJECTS_ASSERTION: PASS")
        meta.append("APP_AUTH_ASSERTION: PASS")
    except Exception as exc:
        pgcode = getattr(exc, "pgcode", "NO_PGCODE")
        meta.append(f"STOP: {type(exc).__name__}")
        meta.append(f"PGCODE_ONLY: {pgcode}")
        meta.append("EXCEPTION_TEXT_PRINTED: NO")
    finally:
        meta.append(f"FINISHED: {now_iso()}")
        try:
            (EVIDENCE / f"PREFLIGHT_RESULTS{OUTPUT_SUFFIX}.json").write_text(
                json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
            (EVIDENCE / f"PREFLIGHT_META{OUTPUT_SUFFIX}.txt").write_text(
                "\n".join(meta) + "\n", encoding="utf-8"
            )
            meta.append("EVIDENCE_WRITE: PASS")
        except Exception as exc:
            meta.append(f"EVIDENCE_WRITE_STOP: {type(exc).__name__}")
            result["evidence_write"] = "STOP"
        print("\n".join(meta))
    return 0 if result.get("status") == "PASS" else 6


if __name__ == "__main__":
    sys.exit(main())
