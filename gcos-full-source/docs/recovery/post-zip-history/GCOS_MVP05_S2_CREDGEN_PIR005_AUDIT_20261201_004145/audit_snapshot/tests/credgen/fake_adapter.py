"""离线 Fake PostgreSQL Adapter。

只用于 credgen 单元测试：不连接数据库、不安装 psycopg2、不使用真实口令。
"""

from __future__ import annotations

from types import SimpleNamespace

SYNTHETIC_CREDENTIAL = "SYNTHETIC_CREDENTIAL"
GCOS_LOCK_DB = "gcos_mvp05_s2_test"
GCOS_LOCK_KEY = 5135035219162842436
KEY_HIGH = (GCOS_LOCK_KEY >> 32) & 0xFFFFFFFF
KEY_LOW = GCOS_LOCK_KEY & 0xFFFFFFFF
DATABASE_OID = 42


class FakePgError(Exception):
    def __init__(self, pgcode: str) -> None:
        self.pgcode = pgcode
        super().__init__(pgcode)


class FakeConnection:
    def __init__(self, adapter: "Adapter", kwargs: dict) -> None:
        self.adapter = adapter
        self.kwargs = dict(kwargs)
        self.closed = False
        self.held = 0
        self.acquire_calls = 0
        self.unlock_calls = 0
        self.baseline_reads = 0
        self.auth_probes = 0
        self.pid = adapter.next_pid
        adapter.next_pid += 1
        self.info = SimpleNamespace(password=SYNTHETIC_CREDENTIAL)
        self.adapter.events.append("connect")
        self.adapter.connection_objects.append(self)

    @property
    def uses_pool(self) -> bool:
        return self.adapter.injection.get("uses_pool", self.adapter.uses_pool) is True

    def is_direct(self) -> bool:
        return self.adapter.injection.get("not_direct", False) is not True and not self.uses_pool

    def current_database(self) -> str:
        if self.adapter.injection.get("wrong_database"):
            return "wrong_database"
        return GCOS_LOCK_DB

    def database_oid(self) -> int:
        if self.adapter.injection.get("wrong_database_oid"):
            return 999999
        return DATABASE_OID

    def current_database_oid(self) -> int:
        return self.database_oid()

    def try_advisory_lock(self, key: int, timeout: float):
        self.adapter.events.append("lock_acquire")
        code = self.adapter.injection.get("try_advisory_lock")
        if code:
            raise FakePgError(code)
        if self.adapter.injection.get("acquire_false"):
            return False
        self.acquire_calls += 1
        if self.adapter.lock_held_by_other:
            return False
        self.held += 1
        return True

    def query_pg_locks(self, key: int):
        mode = self.adapter.injection.get("pg_locks")
        if mode == "missing":
            return []
        if mode == "two_rows":
            return [self._lock_row(), self._lock_row()]
        row = self._lock_row()
        if mode == "wrong_mode":
            row["mode"] = "SharedLock"
        if mode == "wrong_subid":
            row["objsubid"] = 2
        if mode == "wrong_db":
            row["database"] = 999999
        if mode == "wrong_pid":
            row["pid"] = -1
        if mode == "wrong_classid":
            row["classid"] = KEY_HIGH + 1
        if mode == "wrong_objid":
            row["objid"] = KEY_LOW + 1
        if mode == "not_granted":
            row["granted"] = False
        return [row]

    def _lock_row(self) -> dict:
        return {
            "locktype": "advisory",
            "objsubid": 1,
            "database": self.database_oid(),
            "pid": self.pid,
            "granted": True,
            "mode": "ExclusiveLock",
            "classid": KEY_HIGH,
            "objid": KEY_LOW,
        }

    def backend_pid(self) -> int:
        if self.adapter.injection.get("pid_changed"):
            return self.pid + 1
        return self.pid

    def advisory_unlock(self, key: int):
        self.unlock_calls += 1
        code = self.adapter.injection.get("advisory_unlock")
        if code:
            raise FakePgError(code)
        if self.adapter.injection.get("unlock_false"):
            return False
        if self.held <= 0:
            return False
        self.held -= 1
        self.adapter.events.append("lock_release")
        return True

    def lock_count(self, key: int) -> int:
        if self.adapter.injection.get("leftover_lock"):
            return 1
        return self.held

    def read_baseline(self):
        self.adapter.events.append("baseline_read")
        self.baseline_reads += 1
        code = self.adapter.injection.get("read_baseline")
        if code:
            raise FakePgError(code)
        return self.adapter.baseline

    def read_db_state(self) -> dict:
        return dict(self.adapter.db_state)

    def commit_generation(self, op: str, generation: int) -> dict:
        self.adapter.events.append("commit_generation")
        self.adapter.commit_calls.append({"op": op, "generation": generation})
        if self.adapter.injection.get("commit_failed"):
            return {"status": "FAILED"}
        if self.adapter.injection.get("commit_unknown"):
            return {"status": "UNKNOWN"}
        self.adapter.db_state = {
            "op_db": op,
            "generation": generation,
            "role_oid": self.adapter.baseline[2],
        }
        if self.adapter.injection.get("commit_disconnect_after_success"):
            raise FakePgError("08006")
        return {
            "status": "COMMITTED",
            "generation": generation,
            "op_db": op,
            "role_oid": self.adapter.baseline[2],
        }

    def auth_probe(self) -> dict:
        self.adapter.events.append("auth_probe")
        self.auth_probes += 1
        password = self.kwargs.get("password")
        if password == "SYNTHETIC_T08_FAIL" and self.kwargs.get("application_name") == "gcos-t08-auth-gate":
            raise FakePgError("28P01")
        code = self.adapter.injection.get("auth_probe")
        if code:
            raise FakePgError(code)
        if self.adapter.injection.get("auth_bad"):
            return {
                "auth_ok": False,
                "pgcode": "28P01",
                "current_user": "",
                "transaction_read_only": False,
            }
        return {
            "auth_ok": True,
            "pgcode": "00000",
            "current_user": self.kwargs.get("user", ""),
            "transaction_read_only": True,
        }

    def close(self) -> None:
        self.closed = True
        self.adapter.events.append("close")


class Adapter:
    def __init__(self) -> None:
        self.connect_calls: list[dict] = []
        self.connection_objects: list[FakeConnection] = []
        self.events: list[str] = []
        self.injection: dict[str, str | bool] = {}
        self.baseline = (10, "0" * 32, 1234)
        self.db_state = {
            "op_db": "0" * 32,
            "generation": 11,
            "role_oid": 1234,
        }
        self.commit_calls: list[dict] = []
        self.lock_held_by_other = False
        self.next_pid = 5000
        self.uses_pool = False

    def connect(self, **kwargs):
        for forbidden in ("dsn", "pool", "poolclass", "connection_factory", "config"):
            if forbidden in kwargs:
                raise FakePgError("P0001")
        if kwargs.get("database") != GCOS_LOCK_DB:
            raise FakePgError("P0001")
        self.connect_calls.append(dict(kwargs))
        return FakeConnection(self, kwargs)
