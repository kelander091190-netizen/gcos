"""生产 psycopg2 Adapter 源码实现。

本任务只提供源码，不安装 psycopg2、不连接数据库、不执行任何 SQL。
连接与 SQL 只在未来获得明确环境授权后，由 credgen 运行时调用。
"""

from __future__ import annotations


GCOS_LOCK_DB = "gcos_mvp05_s2_test"


class ProductionConnection:
    def __init__(self, conn) -> None:
        self._conn = conn
        self.uses_pool = getattr(conn, "pool", None) is not None or "Pool" in type(conn).__name__

    def is_direct(self) -> bool:
        return not self.uses_pool

    def current_database(self) -> str:
        return self._scalar("SELECT current_database()")

    def database_oid(self) -> int:
        return int(self._scalar("SELECT oid FROM pg_database WHERE datname = current_database()"))

    def backend_pid(self) -> int:
        return int(self._scalar("SELECT pg_backend_pid()"))

    def try_advisory_lock(self, key: int, timeout_seconds: float) -> bool:
        return bool(self._scalar("SELECT pg_try_advisory_lock(%s)", (key,)))

    def query_pg_locks(self, key: int) -> list[dict]:
        class_id = (int(key) >> 32) & 0xFFFFFFFF
        obj_id = int(key) & 0xFFFFFFFF
        sql = (
            "SELECT locktype, objsubid, database, pid, granted, mode, classid::bigint AS classid, objid::bigint AS objid "
            "FROM pg_locks "
            "WHERE locktype = 'advisory' AND objsubid = 1 "
            "AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) "
            "AND pid = pg_backend_pid() AND granted AND mode = 'ExclusiveLock' "
            "AND classid::bigint = %s AND objid::bigint = %s"
        )
        return self._rows(sql, (class_id, obj_id))

    def advisory_unlock(self, key: int) -> bool:
        return bool(self._scalar("SELECT pg_advisory_unlock(%s)", (key,)))

    def lock_count(self, key: int) -> int:
        class_id = (int(key) >> 32) & 0xFFFFFFFF
        obj_id = int(key) & 0xFFFFFFFF
        sql = (
            "SELECT count(*)::int FROM pg_locks "
            "WHERE locktype = 'advisory' AND objsubid = 1 "
            "AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) "
            "AND pid = pg_backend_pid() AND granted AND mode = 'ExclusiveLock' "
            "AND classid::bigint = %s AND objid::bigint = %s"
        )
        return int(self._scalar(sql, (class_id, obj_id)))

    def read_baseline(self) -> tuple[int, str, int]:
        row = self._one(
            "SELECT generation, op_db, role_oid FROM gcos_credential_state "
            "WHERE singleton = TRUE"
        )
        return int(row[0]), str(row[1]), int(row[2])

    def read_db_state(self) -> dict:
        row = self._one(
            "SELECT op_db, generation, role_oid FROM gcos_credential_state "
            "WHERE singleton = TRUE"
        )
        return {"op_db": str(row[0]), "generation": int(row[1]), "role_oid": int(row[2])}

    def commit_generation(self, op: str, generation: int) -> dict:
        """在同一 L2 会话内原子提交 generation/op；仅在获得授权后执行。"""

        sql = (
            "UPDATE gcos_credential_state "
            "SET generation = %s, op_db = %s "
            "WHERE singleton = TRUE AND generation = %s "
            "RETURNING generation, op_db, role_oid"
        )
        try:
            self._conn.autocommit = False
            with self._conn.cursor() as cur:
                cur.execute(sql, (generation, op, generation - 1))
                row = cur.fetchone()
                if row is None:
                    self._conn.rollback()
                    return {"status": "FAILED"}
                self._conn.commit()
            return {
                "status": "COMMITTED",
                "generation": int(row[0]),
                "op_db": str(row[1]),
                "role_oid": int(row[2]),
            }
        except Exception:
            try:
                self._conn.rollback()
            except Exception:
                pass
            return {"status": "UNKNOWN"}

    def auth_probe(self) -> dict:
        row = self._one(
            "SELECT current_user, current_setting('transaction_read_only')::boolean"
        )
        return {
            "auth_ok": True,
            "pgcode": "00000",
            "current_user": str(row[0]),
            "transaction_read_only": bool(row[1]),
        }

    def close(self) -> None:
        self._conn.close()

    def _cursor(self):
        return self._conn.cursor()

    def _scalar(self, sql: str, args=None):
        with self._cursor() as cur:
            cur.execute(sql, args)
            row = cur.fetchone()
        return row[0] if row else None

    def _one(self, sql: str, args=None):
        with self._cursor() as cur:
            cur.execute(sql, args)
            return cur.fetchone()

    def _rows(self, sql: str, args=None) -> list[dict]:
        with self._cursor() as cur:
            cur.execute(sql, args)
            columns = [desc[0] for desc in cur.description]
            return [dict(zip(columns, row)) for row in cur.fetchall()]


class Adapter:
    """生产 Adapter：只使用固定库名，不接受外部覆盖。"""

    def connect(self, host, port, database, user, password, application_name):
        if database != GCOS_LOCK_DB:
            raise RuntimeError("fixed database mismatch")
        import psycopg2  # 本任务仅保留源码，不安装、不导入执行

        conn = psycopg2.connect(
            host=host,
            port=port,
            dbname=database,
            user=user,
            password=password,
            application_name=application_name,
        )
        return ProductionConnection(conn)
