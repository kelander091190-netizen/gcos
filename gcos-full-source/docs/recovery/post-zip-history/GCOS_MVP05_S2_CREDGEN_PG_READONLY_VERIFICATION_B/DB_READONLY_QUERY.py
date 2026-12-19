from __future__ import annotations

import hashlib
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import psycopg2
import psycopg2.extensions

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
OUT = WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B"
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")

TARGET_DB = "gcos_mvp05_s2_test"
TARGET_HOST = "127.0.0.1"
TARGET_PORT = 55432
TARGET_ADMIN_USER = "gcos_test_admin"
APP_USER = "gcos_app"
APPLICATION_NAME = "gcos-pg-readonly-verify"


QUERIES: list[tuple[str, str, str]] = [
    (
        "Q01",
        "数据库身份、版本、恢复状态、客户端/服务器地址与只读事务属性",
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
        "目标数据库存在性、允许连接状态与连接限制",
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
        "gcos_app 角色非秘密属性；不查询 pg_authid、rolpassword 或 verifier",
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
  rolvaliduntil,
  (rolvaliduntil IS NULL) AS validuntil_is_null
FROM pg_roles
WHERE rolname = 'gcos_app'
""",
    ),
    (
        "Q04",
        "应用角色对目标库的 CONNECT/TEMPORARY 与 public schema USAGE 权限",
        """
SELECT
  has_database_privilege('gcos_app', 'gcos_mvp05_s2_test', 'CONNECT') AS can_connect,
  has_database_privilege('gcos_app', 'gcos_mvp05_s2_test', 'TEMPORARY') AS can_temp,
  has_schema_privilege('gcos_app', 'public', 'USAGE') AS public_usage
""",
    ),
    (
        "Q05",
        "pg_hba 规则解析结果；只取非秘密元数据",
        """
SELECT
  line_number,
  type,
  database,
  user_name,
  address,
  netmask,
  auth_method,
  options,
  error
FROM pg_hba_file_rules
ORDER BY line_number
""",
    ),
    (
        "Q06",
        "gcos_app 当前连接数与剩余连接额度",
        """
SELECT
  r.rolname,
  r.rolconnlimit,
  (SELECT count(*) FROM pg_stat_activity a WHERE a.usename = r.rolname) AS current_connections,
  CASE
    WHEN r.rolconnlimit = -1 THEN true
    ELSE (r.rolconnlimit - (SELECT count(*) FROM pg_stat_activity a WHERE a.usename = r.rolname)) >= 1
  END AS has_at_least_one_free
FROM pg_roles r
WHERE r.rolname = 'gcos_app'
""",
    ),
    (
        "Q07",
        "public schema 表级 RLS 与 FORCE ROW LEVEL SECURITY 状态",
        """
SELECT
  n.nspname AS schemaname,
  c.relname AS tablename,
  c.relrowsecurity AS rowsecurity,
  c.relforcerowsecurity AS forcerowsecurity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
ORDER BY c.relname
""",
    ),
    (
        "Q08",
        "GCOS 相关角色成员关系；仅连接 pg_roles，不查询 pg_authid",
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
        "Q09",
        "gcos_app 在 public schema 的表级授权摘要",
        """
SELECT
  table_schema,
  table_name,
  privilege_type
FROM information_schema.role_table_grants
WHERE grantee = 'gcos_app'
  AND table_schema = 'public'
ORDER BY table_name, privilege_type
""",
    ),
    (
        "Q10",
        "当前 backend 的 SSL 使用状态",
        """
SELECT
  pid,
  ssl,
  version,
  cipher,
  bits
FROM pg_stat_ssl
WHERE pid = pg_backend_pid()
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
    meta_lines = [
        "GCOS PG READONLY VERIFICATION B — DATABASE SESSION (ATTEMPT 2, CORRECTED QUERIES)",
        "ATTEMPT_1_NOTE: stopped after UndefinedColumn 42703 in Q05; connection rolled back and closed; SQL corrected before this attempt.",
        f"STARTED: {started}",
        f"TARGET_HOST: {TARGET_HOST}",
        f"TARGET_PORT: {TARGET_PORT}",
        f"TARGET_DATABASE: {TARGET_DB}",
        f"TARGET_ADMIN_USER: {TARGET_ADMIN_USER}",
        f"APPLICATION_NAME: {APPLICATION_NAME}",
        "PASSWORD_SOURCE: <USER_HOME>/.gcos_pg16_env/db.env key POSTGRES_PASSWORD",
        "PASSWORD_VALUE_PRINTED: NO",
        "CONNECTION_METHOD: psycopg2.connect keyword parameters; no DSN/command-line password",
        "STARTUP_OPTIONS: default_transaction_read_only=on, statement_timeout=15000, lock_timeout=5000",
    ]
    conn = None
    result: dict[str, object] = {
        "started": started,
        "target_database": TARGET_DB,
        "target_host": TARGET_HOST,
        "target_port": TARGET_PORT,
        "queries": [],
    }
    try:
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
        meta_lines.append("CONNECTION_ESTABLISHED: YES")
        with conn.cursor() as cur:
            cur.execute("SELECT current_setting('transaction_read_only')::boolean, current_database()")
            ro, db = cur.fetchone()
            meta_lines.append(f"READONLY_ASSERTION: {'PASS' if bool(ro) else 'FAIL'}")
            meta_lines.append(f"DATABASE_ASSERTION: {'PASS' if db == TARGET_DB else 'FAIL'}")
            if not bool(ro) or db != TARGET_DB:
                raise RuntimeError("READONLY_OR_DB_ASSERTION_FAILED")

            for qid, purpose, sql in QUERIES:
                text = sql.strip()
                digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
                d1, d2 = split_hash(digest)
                cur.execute(text)
                columns = [description[0] for description in cur.description]
                rows = [[safe_value(v) for v in row] for row in cur.fetchall()]
                entry = {
                    "id": qid,
                    "purpose": purpose,
                    "sql_sha_part1": d1,
                    "sql_sha_part2": d2,
                    "columns": columns,
                    "row_count": len(rows),
                    "rows": rows,
                }
                result["queries"].append(entry)  # type: ignore[union-attr]
        conn.rollback()
        meta_lines.append("TRANSACTION_END: ROLLBACK")
        result["status"] = "PASS"  # type: ignore[index]
    except Exception as exc:  # never print str(exc) or repr(exc)
        pgcode = getattr(exc, "pgcode", "NO_PGCODE")
        meta_lines.append(f"CONNECTION_OR_QUERY_FAILURE: {type(exc).__name__}")
        meta_lines.append(f"PGCODE_ONLY: {pgcode}")
        meta_lines.append("EXCEPTION_TEXT_PRINTED: NO")
        result["status"] = "BLOCKED"  # type: ignore[index]
        if conn is not None:
            try:
                conn.rollback()
                meta_lines.append("TRANSACTION_END: ROLLBACK_AFTER_FAILURE")
            except Exception:
                meta_lines.append("TRANSACTION_END: ROLLBACK_FAILED")
    finally:
        if conn is not None:
            try:
                conn.close()
                meta_lines.append("CONNECTION_CLOSED: YES")
            except Exception:
                meta_lines.append("CONNECTION_CLOSED: NO")
        else:
            meta_lines.append("CONNECTION_CLOSED: NO_CONNECTION")
        meta_lines.append(f"FINISHED: {now_iso()}")

    (OUT / "DB_CONNECTION_META_V2.txt").write_text("\n".join(meta_lines) + "\n", encoding="utf-8")
    (OUT / "DB_RAW_RESULTS_V2.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print("\n".join(meta_lines))
    return 0 if result.get("status") == "PASS" else 6  # type: ignore[union-attr]


if __name__ == "__main__":
    sys.exit(main())
