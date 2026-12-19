from __future__ import annotations

import hashlib
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg2

OUT = Path(__file__).resolve().parent
OUTPUT_SUFFIX = "_V3"
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")

TARGET_DB = "gcos_mvp05_s2_test"
TARGET_HOST = "127.0.0.1"
TARGET_PORT = 55432
TARGET_ADMIN_USER = "gcos_test_admin"
TARGET_DB_OID = 16385
APP_USER = "gcos_app"
APPLICATION_NAME = "gcos-cart-structure-readonly"

QUERIES: list[tuple[str, str, str]] = [
    (
        "Q01",
        "Identity, version, recovery state and transaction read-only assertion",
        """
SELECT
  current_user AS current_user,
  session_user AS session_user,
  current_database() AS current_database,
  version() AS server_version,
  current_setting('server_version_num')::int AS server_version_num,
  pg_is_in_recovery() AS in_recovery,
  inet_server_addr()::text AS server_addr,
  inet_server_port() AS server_port,
  inet_client_addr()::text AS client_addr,
  inet_client_port() AS client_port,
  current_setting('application_name') AS application_name,
  current_setting('transaction_read_only')::boolean AS transaction_read_only,
  current_setting('ssl') AS ssl_setting
""",
    ),
    (
        "Q02",
        "Target database OID and non-secret database attributes",
        """
SELECT
  oid,
  datname,
  pg_get_userbyid(datdba) AS owner,
  datallowconn,
  datconnlimit
FROM pg_database
WHERE datname = 'gcos_mvp05_s2_test'
""",
    ),
    (
        "Q03",
        "public.cart and public.cart_item column shape",
        """
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  a.attnum AS ordinal_position,
  a.attname AS column_name,
  format_type(a.atttypid, a.atttypmod) AS formatted_type,
  a.attnotnull AS not_null,
  a.atthasdef AS has_default,
  pg_get_expr(ad.adbin, ad.adrelid) AS column_default,
  a.attidentity AS identity,
  a.attgenerated AS generated
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid
LEFT JOIN pg_attrdef ad ON ad.adrelid = c.oid AND ad.adnum = a.attnum
WHERE n.nspname = 'public'
  AND c.relname IN ('cart', 'cart_item')
  AND a.attnum > 0
  AND NOT a.attisdropped
ORDER BY c.relname, a.attnum
""",
    ),
    (
        "Q04",
        "Constraints on public.cart and public.cart_item",
        """
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  k.conname AS constraint_name,
  k.contype AS constraint_type,
  pg_get_constraintdef(k.oid) AS definition,
  k.convalidated AS validated,
  k.condeferrable AS deferrable,
  k.condeferred AS deferred
FROM pg_constraint k
JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('cart', 'cart_item')
ORDER BY c.relname, k.conname
""",
    ),
    (
        "Q05",
        "Indexes on public.cart and public.cart_item",
        """
SELECT
  n.nspname AS schema_name,
  t.relname AS table_name,
  i.relname AS index_name,
  x.indisunique AS is_unique,
  x.indisprimary AS is_primary,
  x.indisvalid AS is_valid,
  x.indisready AS is_ready,
  pg_get_indexdef(x.indexrelid) AS definition
FROM pg_index x
JOIN pg_class i ON i.oid = x.indexrelid
JOIN pg_class t ON t.oid = x.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname IN ('cart', 'cart_item')
ORDER BY t.relname, i.relname
""",
    ),
    (
        "Q06",
        "RLS and FORCE RLS on public.cart and public.cart_item",
        """
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  c.relrowsecurity AS row_security,
  c.relforcerowsecurity AS force_row_security
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('cart', 'cart_item')
ORDER BY c.relname
""",
    ),
    (
        "Q07",
        "RLS policies on public.cart and public.cart_item",
        """
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  p.polname AS policy_name,
  CASE p.polcmd::text
    WHEN 'r' THEN 'SELECT'
    WHEN 'a' THEN 'INSERT'
    WHEN 'w' THEN 'UPDATE'
    WHEN 'd' THEN 'DELETE'
    WHEN '*' THEN 'ALL'
    ELSE p.polcmd::text
  END AS command_scope,
  array_to_string(
    ARRAY(
      SELECT CASE WHEN r = 0 THEN 'public' ELSE pg_get_userbyid(r) END
      FROM unnest(p.polroles::oid[]) AS r
    ),
    ','
  ) AS policy_roles,
  pg_get_expr(p.polqual, p.polrelid) AS using_expression,
  pg_get_expr(p.polwithcheck, p.polrelid) AS check_expression
FROM pg_policy p
JOIN pg_class c ON c.oid = p.polrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('cart', 'cart_item')
ORDER BY c.relname, p.polname
""",
    ),
    (
        "Q08",
        "gcos_app database and public schema privileges",
        """
SELECT
  has_database_privilege('gcos_app', 'gcos_mvp05_s2_test', 'CONNECT') AS can_connect,
  has_database_privilege('gcos_app', 'gcos_mvp05_s2_test', 'TEMPORARY') AS can_temp,
  has_schema_privilege('gcos_app', 'public', 'USAGE') AS public_usage,
  has_schema_privilege('gcos_app', 'public', 'CREATE') AS public_create
""",
    ),
    (
        "Q09",
        "gcos_app explicit table privileges on public.cart and public.cart_item",
        """
SELECT 'public' AS schema_name, 'cart' AS table_name,
  has_table_privilege('gcos_app', 'public.cart', 'SELECT') AS select_priv,
  has_table_privilege('gcos_app', 'public.cart', 'INSERT') AS insert_priv,
  has_table_privilege('gcos_app', 'public.cart', 'UPDATE') AS update_priv,
  has_table_privilege('gcos_app', 'public.cart', 'DELETE') AS delete_priv,
  has_table_privilege('gcos_app', 'public.cart', 'TRUNCATE') AS truncate_priv,
  has_table_privilege('gcos_app', 'public.cart', 'REFERENCES') AS references_priv,
  has_table_privilege('gcos_app', 'public.cart', 'TRIGGER') AS trigger_priv
UNION ALL
SELECT 'public' AS schema_name, 'cart_item' AS table_name,
  has_table_privilege('gcos_app', 'public.cart_item', 'SELECT'),
  has_table_privilege('gcos_app', 'public.cart_item', 'INSERT'),
  has_table_privilege('gcos_app', 'public.cart_item', 'UPDATE'),
  has_table_privilege('gcos_app', 'public.cart_item', 'DELETE'),
  has_table_privilege('gcos_app', 'public.cart_item', 'TRUNCATE'),
  has_table_privilege('gcos_app', 'public.cart_item', 'REFERENCES'),
  has_table_privilege('gcos_app', 'public.cart_item', 'TRIGGER')
ORDER BY table_name
""",
    ),
    (
        "Q10",
        "Public sequence inventory",
        """
SELECT
  n.nspname AS schema_name,
  c.relname AS sequence_name,
  pg_get_userbyid(c.relowner) AS sequence_owner
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'S'
ORDER BY c.relname
""",
    ),
    (
        "Q11",
        "gcos_app privileges on each public sequence",
        """
SELECT
  n.nspname AS schema_name,
  c.relname AS sequence_name,
  has_sequence_privilege('gcos_app', quote_ident(n.nspname) || '.' || quote_ident(c.relname), 'USAGE') AS usage_priv,
  has_sequence_privilege('gcos_app', quote_ident(n.nspname) || '.' || quote_ident(c.relname), 'SELECT') AS select_priv,
  has_sequence_privilege('gcos_app', quote_ident(n.nspname) || '.' || quote_ident(c.relname), 'UPDATE') AS update_priv
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'S'
ORDER BY c.relname
""",
    ),
    (
        "Q12",
        "Current catalog counts for historical comparison",
        """
SELECT
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')) AS table_count,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'i') AS index_rel_count,
  (SELECT count(*) FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid
   JOIN pg_namespace n ON n.oid = i.relnamespace WHERE n.nspname = 'public') AS index_count,
  (SELECT count(*) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
   JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public') AS constraint_count,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public') AS function_count,
  (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
   JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND NOT t.tgisinternal) AS trigger_count,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relrowsecurity) AS rls_table_count,
  (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public') AS policy_count
""",
    ),
    (
        "Q13",
        "0014a product unique constraint shape",
        """
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  k.conname AS constraint_name,
  k.contype AS constraint_type,
  pg_get_constraintdef(k.oid) AS definition,
  k.convalidated AS validated,
  k.condeferrable AS deferrable,
  k.condeferred AS deferred
FROM pg_constraint k
JOIN pg_class c ON c.oid = k.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname = 'product'
  AND k.conname = 'product_id_store_tenant_uq'
""",
    ),
    (
        "Q14",
        "Non-secret role attributes for gcos_app and gcos_test_admin",
        """
SELECT
  oid,
  rolname,
  rolsuper,
  rolinherit,
  rolcreaterole,
  rolcreatedb,
  rolcanlogin,
  rolreplication,
  rolbypassrls,
  rolconnlimit,
  (rolvaliduntil IS NULL) AS validuntil_is_null
FROM pg_roles
WHERE rolname IN ('gcos_app', 'gcos_test_admin')
ORDER BY rolname
""",
    ),
    (
        "Q15",
        "GCOS role memberships using pg_roles only",
        """
SELECT
  r.rolname AS role_name,
  m.rolname AS member_name,
  g.rolname AS grantor_name,
  a.admin_option
FROM pg_auth_members a
JOIN pg_roles r ON r.oid = a.roleid
JOIN pg_roles m ON m.oid = a.member
JOIN pg_roles g ON g.oid = a.grantor
WHERE r.rolname LIKE 'gcos%'
   OR m.rolname LIKE 'gcos%'
ORDER BY role_name, member_name
""",
    ),
    (
        "Q16",
        "0014a backing index for public.product unique constraint",
        """
SELECT
  n.nspname AS schema_name,
  t.relname AS table_name,
  i.relname AS index_name,
  x.indisunique AS is_unique,
  x.indisvalid AS is_valid,
  x.indisready AS is_ready,
  pg_get_indexdef(x.indexrelid) AS definition
FROM pg_index x
JOIN pg_class i ON i.oid = x.indexrelid
JOIN pg_class t ON t.oid = x.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname = 'product'
  AND i.relname = 'product_id_store_tenant_uq'
""",
    ),
]


def now_iso() -> str:
    return datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")


def load_admin_password() -> str:
    values: dict[str, str] = {}
    for raw in ENV_FILE.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip()
    if "POSTGRES_PASSWORD" not in values:
        raise RuntimeError("ADMIN_PASSWORD_KEY_MISSING")
    return values["POSTGRES_PASSWORD"]


def split_hash(value: str) -> tuple[str, str]:
    value = value.upper()
    return value[:32], value[32:]


def safe_value(value: object) -> str:
    if value is None:
        return "NULL"
    return str(value)


def main() -> int:
    started = now_iso()
    meta = [
        "GCOS CART POSTGRES STRUCTURE READONLY VERIFICATION 001",
        f"STARTED: {started}",
        f"TARGET_HOST: {TARGET_HOST}",
        f"TARGET_PORT: {TARGET_PORT}",
        f"TARGET_DATABASE: {TARGET_DB}",
        f"TARGET_ADMIN_USER: {TARGET_ADMIN_USER}",
        f"APPLICATION_NAME: {APPLICATION_NAME}",
        "PASSWORD_SOURCE: <USER_HOME>/.gcos_pg16_env/db.env key POSTGRES_PASSWORD",
        "PASSWORD_VALUE_PRINTED: NO",
        "CONNECTION_METHOD: psycopg2 keyword parameters; no DSN/command-line password",
        "STARTUP_OPTIONS: default_transaction_read_only=on, statement_timeout=15000, lock_timeout=5000",
        "ADVISORY_LOCK_ACQUIRED: NO",
        "PG_AUTHID_QUERIED: NO",
        "SECRET_FIELDS_QUERIED: NO",
        "EXCEPTION_TEXT_PRINTED: NO",
    ]
    conn = None
    result: dict[str, object] = {
        "started": started,
        "target_database": TARGET_DB,
        "target_host": TARGET_HOST,
        "target_port": TARGET_PORT,
        "target_admin_user": TARGET_ADMIN_USER,
        "application_name": APPLICATION_NAME,
        "queries": [],
    }
    status = "STOP"
    try:
        for qid, _purpose, sql in QUERIES:
            head = " ".join(sql.strip().split()).upper()
            if not head.startswith("SELECT ") or ";" in head.rstrip(";"):
                raise RuntimeError("SQL_SAFETY_ASSERTION_FAILED")

        password = load_admin_password()
        conn = psycopg2.connect(
            host=TARGET_HOST,
            port=TARGET_PORT,
            dbname=TARGET_DB,
            user=TARGET_ADMIN_USER,
            password=password,
            application_name=APPLICATION_NAME,
            connect_timeout=10,
            sslmode="prefer",
            options="-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=5000",
        )
        meta.append("CONNECTION_ESTABLISHED: YES")
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT current_setting('transaction_read_only')::boolean,
                       current_database(),
                       current_user,
                       pg_is_in_recovery()
                """
            )
            ro, dbname, user, in_recovery = cur.fetchone()
            meta.append(f"READONLY_ASSERTION: {'PASS' if bool(ro) else 'FAIL'}")
            meta.append(f"DATABASE_ASSERTION: {'PASS' if dbname == TARGET_DB else 'FAIL'}")
            meta.append(f"USER_ASSERTION: {'PASS' if user == TARGET_ADMIN_USER else 'FAIL'}")
            meta.append(f"RECOVERY_ASSERTION: {'PASS' if not bool(in_recovery) else 'FAIL'}")
            if not bool(ro) or dbname != TARGET_DB or user != TARGET_ADMIN_USER or bool(in_recovery):
                raise RuntimeError("IDENTITY_OR_READONLY_ASSERTION_FAILED")

            cur.execute(
                "SELECT oid FROM pg_database WHERE datname = 'gcos_mvp05_s2_test'"
            )
            row = cur.fetchone()
            oid = int(row[0]) if row else None
            meta.append(f"DATABASE_OID: {oid if oid is not None else 'MISSING'}")
            meta.append(
                f"OID_ASSERTION: {'PASS' if oid == TARGET_DB_OID else 'FAIL'}"
            )
            if oid != TARGET_DB_OID:
                raise RuntimeError("DATABASE_OID_ASSERTION_FAILED")
            result["database_oid"] = oid  # type: ignore[assignment]

            for qid, purpose, sql in QUERIES:
                text = sql.strip()
                digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
                d1, d2 = split_hash(digest)
                cur.execute(text)
                columns = [description[0] for description in cur.description]
                rows = [[safe_value(v) for v in row] for row in cur.fetchall()]
                result["queries"].append(  # type: ignore[union-attr]
                    {
                        "id": qid,
                        "purpose": purpose,
                        "sql_sha_part1": d1,
                        "sql_sha_part2": d2,
                        "columns": columns,
                        "row_count": len(rows),
                        "rows": rows,
                    }
                )
        conn.rollback()
        meta.append("TRANSACTION_END: ROLLBACK")
        status = "PASS"
        result["status"] = status  # type: ignore[assignment]
    except Exception as exc:
        pgcode = getattr(exc, "pgcode", "NO_PGCODE")
        meta.append(f"QUERY_OR_CONNECTION_FAILURE: {type(exc).__name__}")
        meta.append(f"PGCODE_ONLY: {pgcode}")
        meta.append("EXCEPTION_TEXT_PRINTED: NO")
        status = "STOP"
        result["status"] = status  # type: ignore[assignment]
        if conn is not None:
            try:
                conn.rollback()
                meta.append("TRANSACTION_END: ROLLBACK_AFTER_FAILURE")
            except Exception:
                meta.append("TRANSACTION_END: ROLLBACK_FAILED")
    finally:
        if conn is not None:
            try:
                conn.close()
                meta.append("CONNECTION_CLOSED: YES")
            except Exception:
                meta.append("CONNECTION_CLOSED: NO")
        else:
            meta.append("CONNECTION_CLOSED: NO_CONNECTION")
        meta.append(f"FINISHED: {now_iso()}")

    (OUT / f"DB_CONNECTION_META{OUTPUT_SUFFIX}.txt").write_text(
        "\n".join(meta) + "\n", encoding="utf-8"
    )
    (OUT / f"DB_RAW_STRUCTURE_RESULTS{OUTPUT_SUFFIX}.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print("\n".join(meta))
    return 0 if status == "PASS" else 6


if __name__ == "__main__":
    sys.exit(main())
