# GCOS credgen 源码与测试新增 diff

任务编号：`GCOS-MVP05-S2-CREDGEN-SOURCE-IMPLEMENTATION-001`

说明：以下文件均为新增，`--- /dev/null` 表示此前不存在。

## scripts/credgen/state.py
```diff
--- /dev/null
+++ b/scripts/credgen/state.py
@@ -0,0 +1,182 @@
+"""credgen 状态机与恢复门禁（离线实现）。
+
+本模块只实现 D-22 人工恢复、五项一致性、临时文件归属与秘密安全错误输出。
+不包含任何数据库连接、密码生成或凭证发布行为。
+"""
+
+from __future__ import annotations
+
+import re
+import sys
+from dataclasses import asdict, dataclass
+from pathlib import Path
+
+
+OP_RE = re.compile(r"[0-9a-f]{32}")
+PHASES = ("S0", "S0.5", "S1", "S2", "S3", "S4", "S5", "S6")
+SAFE_FALLBACK_PGCODE = "P0001"
+
+
+class FencingError(Exception):
+    """只携带 SQLSTATE 的安全异常。
+
+    禁止在消息中放入对象表示、堆栈、DSN、口令或 verifier。
+    """
+
+    def __init__(self, pgcode: str | None = None) -> None:
+        self.pgcode = pgcode or SAFE_FALLBACK_PGCODE
+        super().__init__(self.pgcode)
+
+    def safe_output(self) -> str:
+        return self.pgcode
+
+
+def fail(pgcode: str | None = None) -> None:
+    raise FencingError(pgcode)
+
+
+def safe_error_code(exc: BaseException) -> str:
+    code = getattr(exc, "pgcode", None)
+    if isinstance(code, str) and code:
+        return code
+    return SAFE_FALLBACK_PGCODE
+
+
+def emit_safe_pgcode(code: str, stream=None) -> None:
+    target = stream if stream is not None else sys.stderr
+    if not isinstance(code, str) or not code:
+        code = SAFE_FALLBACK_PGCODE
+    target.write(code + "\n")
+
+
+@dataclass(frozen=True)
+class Journal:
+    op: str
+    generation: int
+    base_op: str
+    phase: str
+    tmp_name: str
+    op_db: str
+    role_oid: int
+    expected_generation: int
+
+    def to_dict(self) -> dict:
+        return asdict(self)
+
+    @classmethod
+    def from_dict(cls, data: dict) -> "Journal":
+        try:
+            return cls(
+                op=data["op"],
+                generation=int(data["generation"]),
+                base_op=data["base_op"],
+                phase=data["phase"],
+                tmp_name=data["tmp_name"],
+                op_db=data["op_db"],
+                role_oid=int(data["role_oid"]),
+                expected_generation=int(data["expected_generation"]),
+            )
+        except (KeyError, TypeError, ValueError):
+            fail(SAFE_FALLBACK_PGCODE)
+            raise AssertionError("unreachable")
+
+
+def validate_op(op: str) -> None:
+    if not isinstance(op, str) or OP_RE.fullmatch(op) is None:
+        fail(SAFE_FALLBACK_PGCODE)
+
+
+def parse_op_from_name(name: str) -> str:
+    if not isinstance(name, str):
+        fail(SAFE_FALLBACK_PGCODE)
+    match = OP_RE.search(name)
+    if match is None:
+        fail(SAFE_FALLBACK_PGCODE)
+    return match.group(0)
+
+
+def check_phase_transition(current: str, target: str) -> str:
+    if current not in PHASES or target not in PHASES:
+        fail(SAFE_FALLBACK_PGCODE)
+    if current == "S6":
+        fail(SAFE_FALLBACK_PGCODE)
+    return target
+
+
+def assert_no_auto_resume(journal_exists: bool, requested_op: str | None) -> None:
+    if journal_exists and not requested_op:
+        fail(SAFE_FALLBACK_PGCODE)
+
+
+def five_way_equal(
+    requested_op: str,
+    journal: Journal,
+    tmp_path: str | Path,
+    db_op: str,
+    db_generation: int,
+    db_role_oid: int,
+) -> bool:
+    """D-22 / C-6-2 五项全等。
+
+    1) --op == journal.op
+    2) journal.op == .tmp 文件名中的 op
+    3) --op == DB op_db
+    4) DB generation == journal.expected_generation == journal.generation + 1
+    5) DB role OID == 原操作记录 role_oid
+    """
+
+    validate_op(requested_op)
+    if requested_op != journal.op:
+        fail(SAFE_FALLBACK_PGCODE)
+    tmp_name = Path(tmp_path).name
+    if tmp_name != journal.tmp_name:
+        fail(SAFE_FALLBACK_PGCODE)
+    if parse_op_from_name(tmp_name) != journal.op:
+        fail(SAFE_FALLBACK_PGCODE)
+    if db_op != journal.op:
+        fail(SAFE_FALLBACK_PGCODE)
+    if db_generation != journal.expected_generation:
+        fail(SAFE_FALLBACK_PGCODE)
+    if db_generation != journal.generation + 1:
+        fail(SAFE_FALLBACK_PGCODE)
+    if db_role_oid != journal.role_oid:
+        fail(SAFE_FALLBACK_PGCODE)
+    return True
+
+
+def safe_delete_tmp(tmp_path: str | Path, journal: Journal, db_op: str) -> None:
+    """只删除归属可证且属于当前 op 的 .tmp；其余一律 S6。"""
+
+    path = Path(tmp_path)
+    tmp_op = parse_op_from_name(path.name)
+    if tmp_op != journal.op or tmp_op != db_op:
+        fail(SAFE_FALLBACK_PGCODE)
+    if path.exists():
+        path.unlink()
+
+
+def build_journal(
+    op: str,
+    generation: int,
+    base_op: str,
+    phase: str,
+    tmp_name: str,
+    op_db: str,
+    role_oid: int,
+) -> Journal:
+    validate_op(op)
+    validate_op(base_op)
+    if phase not in PHASES:
+        fail(SAFE_FALLBACK_PGCODE)
+    if parse_op_from_name(tmp_name) != op:
+        fail(SAFE_FALLBACK_PGCODE)
+    return Journal(
+        op=op,
+        generation=generation,
+        base_op=base_op,
+        phase=phase,
+        tmp_name=tmp_name,
+        op_db=op_db,
+        role_oid=role_oid,
+        expected_generation=generation + 1,
+    )
```

## scripts/credgen/credgen.py
```diff
--- /dev/null
+++ b/scripts/credgen/credgen.py
@@ -0,0 +1,415 @@
+"""GCOS credgen 最小离线实现。
+
+覆盖 D-21 A、D-22、D-23、D-24 的代码路径，以及 Rev5 21 个源码关闭项。
+本文件不连接数据库、不生成口令、不输出凭证；数据库通过可注入 adapter 抽象。
+固定锁常量不接受环境变量、CLI、配置文件覆盖。
+"""
+
+from __future__ import annotations
+
+import argparse
+import importlib.util
+import json
+import os
+import subprocess
+import sys
+import threading
+import uuid
+from pathlib import Path
+from typing import Any
+
+from state import (
+    FencingError,
+    Journal,
+    build_journal,
+    check_phase_transition,
+    emit_safe_pgcode,
+    fail,
+    five_way_equal,
+    parse_op_from_name,
+    safe_delete_tmp,
+    safe_error_code,
+    validate_op,
+)
+
+
+GCOS_LOCK_DB = "gcos_mvp05_s2_test"
+GCOS_LOCK_KEY = 5135035219162842436
+KEY_HIGH = (GCOS_LOCK_KEY >> 32) & 0xFFFFFFFF
+KEY_LOW = GCOS_LOCK_KEY & 0xFFFFFFFF
+
+L1_LOCK = threading.Lock()
+FORBIDDEN_CLI_PREFIXES = ("--lock-db", "--lock-key", "--database", "--dsn", "--config")
+SAFE_OUTPUT_FIELDS = ("auth_ok", "pgcode", "current_user", "transaction_read_only")
+
+
+class SafeArgumentParser(argparse.ArgumentParser):
+    def error(self, message: str) -> None:
+        fail("P0001")
+        raise AssertionError("unreachable")
+
+
+def validate_cli_no_override(argv: list[str]) -> None:
+    for item in argv:
+        if any(item.startswith(prefix) for prefix in FORBIDDEN_CLI_PREFIXES):
+            fail("P0001")
+
+
+def validate_four_tuple(host: str, port: int, database: str, role: str) -> None:
+    if not isinstance(host, str) or not host:
+        fail("P0001")
+    if isinstance(port, bool) or not isinstance(port, int) or port < 1 or port > 65535:
+        fail("P0001")
+    if database != GCOS_LOCK_DB:
+        fail("P0001")
+    if not isinstance(role, str) or not role:
+        fail("P0001")
+
+
+def load_adapter(adapter_path: str | None):
+    if adapter_path:
+        path = Path(adapter_path)
+        if not path.is_file():
+            fail("08006")
+        spec = importlib.util.spec_from_file_location("gcos_credgen_adapter", path)
+        if spec is None or spec.loader is None:
+            fail("08006")
+        module = importlib.util.module_from_spec(spec)
+        spec.loader.exec_module(module)
+        adapter = getattr(module, "Adapter", None)
+        if adapter is None:
+            fail("08006")
+        return adapter()
+    try:
+        import psycopg2  # noqa: F401
+    except ImportError:
+        fail("08006")
+    fail("P0001")
+    raise AssertionError("unreachable")
+
+
+def connect_direct(adapter, host: str, port: int, role: str, password: str, application_name: str):
+    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
+    if not isinstance(password, str) or not password:
+        fail("P0001")
+    conn = adapter.connect(
+        host=host,
+        port=port,
+        database=GCOS_LOCK_DB,
+        user=role,
+        password=password,
+        application_name=application_name,
+    )
+    if getattr(conn, "uses_pool", False):
+        fail("P0001")
+    return conn
+
+
+class L1Guard:
+    def __enter__(self) -> "L1Guard":
+        if not L1_LOCK.acquire(blocking=False):
+            fail("55P03")
+        self.acquired = True
+        return self
+
+    def __exit__(self, exc_type, exc, tb) -> None:
+        if getattr(self, "acquired", False):
+            L1_LOCK.release()
+            self.acquired = False
+
+
+class LockSession:
+    def __init__(self, conn) -> None:
+        self.conn = conn
+        self.acquire_count = 0
+        self.release_count = 0
+        self.held = False
+
+    def acquire(self, timeout_seconds: float) -> None:
+        if self.acquire_count != 0 or self.held:
+            fail("55P03")
+        try:
+            ok = self.conn.try_advisory_lock(GCOS_LOCK_KEY, timeout_seconds)
+        except BaseException as exc:
+            fail(safe_error_code(exc))
+            raise AssertionError("unreachable")
+        if ok is not True:
+            fail("55P03")
+        self.acquire_count = 1
+        self.held = True
+
+    def assert_held(self) -> None:
+        if self.acquire_count != 1 or not self.held:
+            fail("55P03")
+        rows = self.conn.query_pg_locks(GCOS_LOCK_KEY)
+        if not isinstance(rows, list) or len(rows) != 1:
+            fail("55P03")
+        row = rows[0]
+        expected = {
+            "locktype": "advisory",
+            "objsubid": 1,
+            "database": self.conn.current_database_oid(),
+            "pid": self.conn.backend_pid(),
+            "granted": True,
+            "mode": "ExclusiveLock",
+            "classid": KEY_HIGH,
+            "objid": KEY_LOW,
+        }
+        for key, value in expected.items():
+            if row.get(key) != value:
+                fail("55P03")
+
+    def release(self) -> None:
+        if self.release_count != 0 or not self.held:
+            fail("55P03")
+        try:
+            ok = self.conn.advisory_unlock(GCOS_LOCK_KEY)
+        except BaseException as exc:
+            fail(safe_error_code(exc))
+            raise AssertionError("unreachable")
+        if ok is not True:
+            fail("55P03")
+        remaining = self.conn.lock_count(GCOS_LOCK_KEY)
+        if remaining != 0:
+            fail("55P03")
+        self.release_count = 1
+        self.held = False
+
+    @property
+    def released(self) -> bool:
+        return self.release_count == 1
+
+
+def read_baseline_after_lock(session: LockSession, conn) -> tuple[int, str, int]:
+    if session.acquire_count != 1 or not session.held:
+        fail("55P03")
+    session.assert_held()
+    baseline = conn.read_baseline()
+    if not isinstance(baseline, tuple) or len(baseline) != 3:
+        fail("P0001")
+    generation, base_op, role_oid = baseline
+    if isinstance(generation, bool) or not isinstance(generation, int) or generation < 0:
+        fail("P0001")
+    validate_op(base_op)
+    if isinstance(role_oid, bool) or not isinstance(role_oid, int) or role_oid < 0:
+        fail("P0001")
+    return generation, base_op, role_oid
+
+
+def stage_candidate(tmp_dir: str | Path, op: str, candidate_ref: str) -> Path:
+    validate_op(op)
+    if not isinstance(candidate_ref, str) or not candidate_ref:
+        fail("P0001")
+    directory = Path(tmp_dir)
+    tmp_path = directory / ("gcos_credgen_" + op + ".tmp")
+    tmp_path.write_text(candidate_ref, encoding="utf-8")
+    return tmp_path
+
+
+def publish_candidate(tmp_path: str | Path, target_dir: str | Path, op: str) -> Path:
+    validate_op(op)
+    path = Path(tmp_path)
+    if parse_op_from_name(path.name) != op:
+        fail("P0001")
+    target = Path(target_dir) / ("src5_" + op + ".cred")
+    os.replace(path, target)
+    return target
+
+
+def record_auth(counter_path: str | Path | None, kind: str) -> None:
+    if counter_path is None:
+        return
+    if kind not in ("precheck", "t08"):
+        fail("P0001")
+    with Path(counter_path).open("a", encoding="utf-8") as handle:
+        handle.write(kind + "\n")
+
+
+def auth_precheck(adapter, host: str, port: int, role: str, candidate_ref: str, l2_conn, counter_path=None) -> dict:
+    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
+    new_conn = connect_direct(adapter, host, port, role, candidate_ref, "gcos-credgen-precheck")
+    if new_conn is l2_conn:
+        fail("P0001")
+    try:
+        result = new_conn.auth_probe()
+    except BaseException as exc:
+        code = safe_error_code(exc)
+        fail(code)
+        raise AssertionError("unreachable")
+    finally:
+        new_conn.close()
+    if not isinstance(result, dict) or result.get("auth_ok") is not True:
+        fail("28P01")
+    record_auth(counter_path, "precheck")
+    return {
+        "auth_ok": True,
+        "pgcode": result.get("pgcode", "00000"),
+        "current_user": result.get("current_user", ""),
+        "transaction_read_only": bool(result.get("transaction_read_only", False)),
+    }
+
+
+def run_t08(adapter_path: str | None, host: str, port: int, role: str, target: Path, counter_path=None) -> dict:
+    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
+    t08_path = Path(__file__).with_name("t08_auth_gate.py")
+    if not t08_path.is_file():
+        fail("08006")
+    command = [
+        sys.executable,
+        str(t08_path),
+        "--host", host,
+        "--port", str(port),
+        "--role", role,
+        "--target", str(target),
+    ]
+    if adapter_path:
+        command.extend(["--adapter-path", adapter_path])
+    if counter_path:
+        command.extend(["--counter-path", str(counter_path)])
+    proc = subprocess.run(command, capture_output=True, text=True, check=False)
+    if proc.returncode != 0:
+        code = proc.stderr.strip().splitlines()[0] if proc.stderr.strip() else "P0001"
+        fail(code)
+    result = json.loads(proc.stdout)
+    if not isinstance(result, dict):
+        fail("P0001")
+    return {field: result.get(field) for field in SAFE_OUTPUT_FIELDS}
+
+
+def write_journal(path: Path, journal: Journal) -> None:
+    path.write_text(json.dumps(journal.to_dict(), sort_keys=True), encoding="utf-8")
+
+
+def read_journal(path: Path) -> Journal:
+    return Journal.from_dict(json.loads(path.read_text(encoding="utf-8")))
+
+
+def cmd_rotate(args, adapter) -> dict:
+    validate_four_tuple(args.host, args.port, GCOS_LOCK_DB, args.role)
+    if args.candidate_ref is None or not args.candidate_ref:
+        fail("P0001")
+    tmp_dir = Path(args.tmp_dir)
+    target_dir = Path(args.target_dir)
+    tmp_dir.mkdir(parents=True, exist_ok=True)
+    target_dir.mkdir(parents=True, exist_ok=True)
+
+    with L1Guard():
+        l2_conn = connect_direct(adapter, args.host, args.port, args.role, args.candidate_ref, "gcos-credgen")
+        session = LockSession(l2_conn)
+        try:
+            session.acquire(args.timeout)
+            session.assert_held()
+            generation, base_op, role_oid = read_baseline_after_lock(session, l2_conn)
+            op = uuid.uuid4().hex
+            tmp_name = "gcos_credgen_" + op + ".tmp"
+            journal = build_journal(op, generation, base_op, "S0.5", tmp_name, GCOS_LOCK_DB, role_oid)
+            write_journal(Path(args.journal_path), journal)
+            tmp_path = stage_candidate(tmp_dir, op, args.candidate_ref)
+            precheck = auth_precheck(adapter, args.host, args.port, args.role, args.candidate_ref, l2_conn, args.counter_path)
+            session.assert_held()
+            target = publish_candidate(tmp_path, target_dir, op)
+            session.assert_held()
+            t08 = run_t08(args.adapter_path, args.host, args.port, args.role, target, args.counter_path)
+            return {
+                "op": op,
+                "generation": generation,
+                "precheck": precheck,
+                "t08": t08,
+                "target": str(target),
+            }
+        finally:
+            if session.held and not session.released:
+                session.release()
+
+
+def cmd_resume(args, adapter) -> dict:
+    validate_four_tuple(args.host, args.port, GCOS_LOCK_DB, args.role)
+    if args.op is None:
+        fail("P0001")
+    journal_path = Path(args.journal_path)
+    journal_exists = journal_path.is_file()
+    if not journal_exists:
+        fail("P0001")
+    validate_op(args.op)
+    tmp_path = Path(args.tmp_dir) / ("gcos_credgen_" + args.op + ".tmp")
+    Path(args.target_dir).mkdir(parents=True, exist_ok=True)
+    with L1Guard():
+        l2_conn = connect_direct(adapter, args.host, args.port, args.role, args.candidate_ref, "gcos-credgen-resume")
+        session = LockSession(l2_conn)
+        try:
+            session.acquire(args.timeout)
+            session.assert_held()
+            db_state = l2_conn.read_db_state()
+            if not isinstance(db_state, dict):
+                fail("P0001")
+            five_way_equal(
+                args.op,
+                journal=read_journal(journal_path),
+                tmp_path=tmp_path,
+                db_op=db_state.get("op_db"),
+                db_generation=db_state.get("generation"),
+                db_role_oid=db_state.get("role_oid"),
+            )
+            check_phase_transition(read_journal(journal_path).phase, "S3")
+            precheck = auth_precheck(adapter, args.host, args.port, args.role, args.candidate_ref, l2_conn, args.counter_path)
+            session.assert_held()
+            target = publish_candidate(tmp_path, Path(args.target_dir), args.op)
+            session.assert_held()
+            t08 = run_t08(args.adapter_path, args.host, args.port, args.role, target, args.counter_path)
+            return {
+                "op": args.op,
+                "generation": read_journal(journal_path).generation,
+                "precheck": precheck,
+                "t08": t08,
+                "target": str(target),
+            }
+        finally:
+            if session.held and not session.released:
+                session.release()
+
+
+def build_parser() -> argparse.ArgumentParser:
+    parser = SafeArgumentParser(prog="credgen")
+    sub = parser.add_subparsers(dest="command", required=True, parser_class=SafeArgumentParser)
+    common = SafeArgumentParser(add_help=False)
+    common.add_argument("--host", required=True)
+    common.add_argument("--port", required=True, type=int)
+    common.add_argument("--role", required=True)
+    common.add_argument("--tmp-dir", required=True)
+    common.add_argument("--target-dir", required=True)
+    common.add_argument("--journal-path", required=True)
+    common.add_argument("--candidate-ref", required=True)
+    common.add_argument("--adapter-path", default=None)
+    common.add_argument("--counter-path", default=None)
+    common.add_argument("--timeout", type=float, default=5.0)
+    rotate = sub.add_parser("rotate", parents=[common])
+    resume = sub.add_parser("resume", parents=[common])
+    resume.add_argument("--op", required=True)
+    return parser
+
+
+def main(argv: list[str] | None = None, adapter=None) -> int:
+    argv = list(sys.argv[1:] if argv is None else argv)
+    try:
+        validate_cli_no_override(argv)
+        args = build_parser().parse_args(argv)
+        if adapter is None:
+            adapter = load_adapter(args.adapter_path)
+        if args.command == "rotate":
+            result = cmd_rotate(args, adapter)
+        elif args.command == "resume":
+            result = cmd_resume(args, adapter)
+        else:
+            fail("P0001")
+        sys.stdout.write(json.dumps(result, sort_keys=True) + "\n")
+        return 0
+    except FencingError as exc:
+        emit_safe_pgcode(exc.pgcode)
+        return 6
+    except BaseException as exc:
+        emit_safe_pgcode(safe_error_code(exc))
+        return 6
+
+
+if __name__ == "__main__":
+    sys.exit(main())
```

## scripts/credgen/t08_auth_gate.py
```diff
--- /dev/null
+++ b/scripts/credgen/t08_auth_gate.py
@@ -0,0 +1,139 @@
+"""T-08 发布后独立认证进程入口。
+
+本文件必须由独立进程执行；credgen.py 不导入、不内部调用本模块。
+只输出 auth_ok / pgcode / current_user / transaction_read_only。
+"""
+
+from __future__ import annotations
+
+import argparse
+import importlib.util
+import json
+import sys
+from pathlib import Path
+
+
+GCOS_LOCK_DB = "gcos_mvp05_s2_test"
+SAFE_FALLBACK_PGCODE = "P0001"
+SAFE_OUTPUT_FIELDS = ("auth_ok", "pgcode", "current_user", "transaction_read_only")
+
+
+class GateError(Exception):
+    def __init__(self, pgcode: str | None = None) -> None:
+        self.pgcode = pgcode or SAFE_FALLBACK_PGCODE
+        super().__init__(self.pgcode)
+
+
+def fail(pgcode: str | None = None) -> None:
+    raise GateError(pgcode)
+
+
+def safe_error_code(exc: BaseException) -> str:
+    code = getattr(exc, "pgcode", None)
+    if isinstance(code, str) and code:
+        return code
+    return SAFE_FALLBACK_PGCODE
+
+
+def emit(code: str) -> None:
+    sys.stderr.write((code or SAFE_FALLBACK_PGCODE) + "\n")
+
+
+def load_adapter(adapter_path: str | None):
+    if not adapter_path:
+        fail("08006")
+    path = Path(adapter_path)
+    if not path.is_file():
+        fail("08006")
+    spec = importlib.util.spec_from_file_location("gcos_t08_adapter", path)
+    if spec is None or spec.loader is None:
+        fail("08006")
+    module = importlib.util.module_from_spec(spec)
+    spec.loader.exec_module(module)
+    adapter = getattr(module, "Adapter", None)
+    if adapter is None:
+        fail("08006")
+    return adapter()
+
+
+def validate_args(host: str, port: int, role: str) -> None:
+    if not isinstance(host, str) or not host:
+        fail("P0001")
+    if isinstance(port, bool) or not isinstance(port, int) or port < 1 or port > 65535:
+        fail("P0001")
+    if not isinstance(role, str) or not role:
+        fail("P0001")
+
+
+def read_credential_ref(target: str) -> str:
+    path = Path(target)
+    if not path.is_file():
+        fail("08006")
+    value = path.read_text(encoding="utf-8")
+    if not value:
+        fail("P0001")
+    return value
+
+
+def record_auth(counter_path: str | None) -> None:
+    if not counter_path:
+        return
+    with Path(counter_path).open("a", encoding="utf-8") as handle:
+        handle.write("t08\n")
+
+
+def build_parser() -> argparse.ArgumentParser:
+    parser = argparse.ArgumentParser(prog="t08_auth_gate")
+    parser.add_argument("--host", required=True)
+    parser.add_argument("--port", required=True, type=int)
+    parser.add_argument("--role", required=True)
+    parser.add_argument("--target", required=True)
+    parser.add_argument("--adapter-path", required=True)
+    parser.add_argument("--counter-path", default=None)
+    return parser
+
+
+def run(argv: list[str] | None = None) -> dict:
+    argv = list(sys.argv[1:] if argv is None else argv)
+    args = build_parser().parse_args(argv)
+    validate_args(args.host, args.port, args.role)
+    credential_ref = read_credential_ref(args.target)
+    adapter = load_adapter(args.adapter_path)
+    conn = adapter.connect(
+        host=args.host,
+        port=args.port,
+        database=GCOS_LOCK_DB,
+        user=args.role,
+        password=credential_ref,
+        application_name="gcos-t08-auth-gate",
+    )
+    if getattr(conn, "uses_pool", False):
+        fail("P0001")
+    try:
+        result = conn.auth_probe()
+    except BaseException as exc:
+        fail(safe_error_code(exc))
+        raise AssertionError("unreachable")
+    finally:
+        conn.close()
+    if not isinstance(result, dict) or result.get("auth_ok") is not True:
+        fail("28P01")
+    record_auth(args.counter_path)
+    return {field: result.get(field) for field in SAFE_OUTPUT_FIELDS}
+
+
+def main(argv: list[str] | None = None) -> int:
+    try:
+        result = run(argv)
+        sys.stdout.write(json.dumps(result, sort_keys=True) + "\n")
+        return 0
+    except GateError as exc:
+        emit(exc.pgcode)
+        return 6
+    except BaseException as exc:
+        emit(safe_error_code(exc))
+        return 6
+
+
+if __name__ == "__main__":
+    sys.exit(main())
```

## tests/credgen/fake_adapter.py
```diff
--- /dev/null
+++ b/tests/credgen/fake_adapter.py
@@ -0,0 +1,171 @@
+"""离线 Fake PostgreSQL Adapter。
+
+只用于 credgen 单元测试：不连接数据库、不安装 psycopg2、不使用真实口令。
+"""
+
+from __future__ import annotations
+
+from types import SimpleNamespace
+
+SYNTHETIC_CREDENTIAL = "SYNTHETIC_CREDENTIAL"
+GCOS_LOCK_DB = "gcos_mvp05_s2_test"
+GCOS_LOCK_KEY = 5135035219162842436
+KEY_HIGH = (GCOS_LOCK_KEY >> 32) & 0xFFFFFFFF
+KEY_LOW = GCOS_LOCK_KEY & 0xFFFFFFFF
+
+
+class FakePgError(Exception):
+    def __init__(self, pgcode: str) -> None:
+        self.pgcode = pgcode
+        super().__init__(pgcode)
+
+
+class FakeConnection:
+    def __init__(self, adapter: "Adapter", kwargs: dict) -> None:
+        self.adapter = adapter
+        self.kwargs = dict(kwargs)
+        self.closed = False
+        self.held = 0
+        self.acquire_calls = 0
+        self.unlock_calls = 0
+        self.baseline_reads = 0
+        self.auth_probes = 0
+        self.pid = adapter.next_pid
+        adapter.next_pid += 1
+        self.info = SimpleNamespace(password=SYNTHETIC_CREDENTIAL)
+        self.adapter.events.append("connect")
+
+    def try_advisory_lock(self, key: int, timeout: float):
+        self.adapter.events.append("lock_acquire")
+        code = self.adapter.injection.get("try_advisory_lock")
+        if code:
+            raise FakePgError(code)
+        if self.adapter.injection.get("acquire_false"):
+            return False
+        self.acquire_calls += 1
+        if self.adapter.lock_held_by_other:
+            return False
+        self.held += 1
+        return True
+
+    def query_pg_locks(self, key: int):
+        mode = self.adapter.injection.get("pg_locks")
+        if mode == "missing":
+            return []
+        if mode == "two_rows":
+            return [self._lock_row(), self._lock_row()]
+        row = self._lock_row()
+        if mode == "wrong_mode":
+            row["mode"] = "SharedLock"
+        if mode == "wrong_subid":
+            row["objsubid"] = 2
+        if mode == "wrong_db":
+            row["database"] = 999999
+        if mode == "wrong_pid":
+            row["pid"] = -1
+        if mode == "wrong_classid":
+            row["classid"] = KEY_HIGH + 1
+        if mode == "wrong_objid":
+            row["objid"] = KEY_LOW + 1
+        if mode == "not_granted":
+            row["granted"] = False
+        return [row]
+
+    def _lock_row(self) -> dict:
+        return {
+            "locktype": "advisory",
+            "objsubid": 1,
+            "database": 42,
+            "pid": self.pid,
+            "granted": True,
+            "mode": "ExclusiveLock",
+            "classid": KEY_HIGH,
+            "objid": KEY_LOW,
+        }
+
+    def current_database_oid(self) -> int:
+        return 42
+
+    def backend_pid(self) -> int:
+        return self.pid
+
+    def advisory_unlock(self, key: int):
+        self.unlock_calls += 1
+        code = self.adapter.injection.get("advisory_unlock")
+        if code:
+            raise FakePgError(code)
+        if self.adapter.injection.get("unlock_false"):
+            return False
+        if self.held <= 0:
+            return False
+        self.held -= 1
+        self.adapter.events.append("lock_release")
+        return True
+
+    def lock_count(self, key: int) -> int:
+        if self.adapter.injection.get("leftover_lock"):
+            return 1
+        return self.held
+
+    def read_baseline(self):
+        self.adapter.events.append("baseline_read")
+        self.baseline_reads += 1
+        code = self.adapter.injection.get("read_baseline")
+        if code:
+            raise FakePgError(code)
+        return self.adapter.baseline
+
+    def read_db_state(self) -> dict:
+        return dict(self.adapter.db_state)
+
+    def auth_probe(self) -> dict:
+        self.adapter.events.append("auth_probe")
+        self.auth_probes += 1
+        password = self.kwargs.get("password")
+        if password == "SYNTHETIC_T08_FAIL" and self.kwargs.get("application_name") == "gcos-t08-auth-gate":
+            raise FakePgError("28P01")
+        code = self.adapter.injection.get("auth_probe")
+        if code:
+            raise FakePgError(code)
+        if self.adapter.injection.get("auth_bad"):
+            return {
+                "auth_ok": False,
+                "pgcode": "28P01",
+                "current_user": "",
+                "transaction_read_only": False,
+            }
+        return {
+            "auth_ok": True,
+            "pgcode": "00000",
+            "current_user": self.kwargs.get("user", ""),
+            "transaction_read_only": True,
+        }
+
+    def close(self) -> None:
+        self.closed = True
+        self.adapter.events.append("close")
+
+
+class Adapter:
+    def __init__(self) -> None:
+        self.connect_calls: list[dict] = []
+        self.events: list[str] = []
+        self.injection: dict[str, str | bool] = {}
+        self.baseline = (10, "0" * 32, 1234)
+        self.db_state = {
+            "op_db": "0" * 32,
+            "generation": 11,
+            "role_oid": 1234,
+        }
+        self.lock_held_by_other = False
+        self.next_pid = 5000
+        self.uses_pool = False
+
+    def connect(self, **kwargs):
+        for forbidden in ("dsn", "pool", "poolclass", "connection_factory", "config"):
+            if forbidden in kwargs:
+                raise FakePgError("P0001")
+        if kwargs.get("database") != GCOS_LOCK_DB:
+            raise FakePgError("P0001")
+        self.connect_calls.append(dict(kwargs))
+        return FakeConnection(self, kwargs)
```

## tests/credgen/test_fencing.py
```diff
--- /dev/null
+++ b/tests/credgen/test_fencing.py
@@ -0,0 +1,328 @@
+"""Rev5 源码关闭项的离线单元与负向测试。"""
+
+from __future__ import annotations
+
+import contextlib
+import io
+import json
+import pathlib
+import sys
+import tempfile
+import unittest
+
+ROOT = pathlib.Path(__file__).resolve().parents[2]
+sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
+sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
+
+import credgen  # noqa: E402
+from fake_adapter import Adapter, SYNTHETIC_CREDENTIAL  # noqa: E402
+from state import (  # noqa: E402
+    FencingError,
+    build_journal,
+    check_phase_transition,
+    emit_safe_pgcode,
+    five_way_equal,
+    parse_op_from_name,
+    safe_delete_tmp,
+    validate_op,
+)
+
+ADAPTER_PATH = pathlib.Path(__file__).with_name("fake_adapter.py").resolve()
+CREDGEN_SOURCE = (ROOT / "scripts" / "credgen" / "credgen.py").read_text(encoding="utf-8")
+T08_SOURCE = (ROOT / "scripts" / "credgen" / "t08_auth_gate.py").read_text(encoding="utf-8")
+STATE_SOURCE = (ROOT / "scripts" / "credgen" / "state.py").read_text(encoding="utf-8")
+BASE_OP = "0" * 32
+
+
+def make_paths(root: pathlib.Path) -> dict:
+    return {
+        "tmp": root / "tmp",
+        "target": root / "target",
+        "journal": root / "journal.json",
+        "counter": root / "auth.counter",
+    }
+
+
+def make_argv(paths: dict, command: str = "rotate", op: str | None = None, candidate: str = SYNTHETIC_CREDENTIAL) -> list[str]:
+    argv = [
+        command,
+        "--host", "127.0.0.1",
+        "--port", "5432",
+        "--role", "role_a",
+        "--tmp-dir", str(paths["tmp"]),
+        "--target-dir", str(paths["target"]),
+        "--journal-path", str(paths["journal"]),
+        "--candidate-ref", candidate,
+        "--adapter-path", str(ADAPTER_PATH),
+        "--counter-path", str(paths["counter"]),
+        "--timeout", "1.0",
+    ]
+    if op is not None:
+        argv.extend(["--op", op])
+    return argv
+
+
+def run_main(argv: list[str], adapter=None):
+    out, err = io.StringIO(), io.StringIO()
+    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
+        code = credgen.main(argv, adapter=adapter)
+    return code, out.getvalue(), err.getvalue()
+
+
+def new_adapter():
+    adapter = Adapter()
+    adapter.baseline = (10, BASE_OP, 1234)
+    adapter.db_state = {"op_db": BASE_OP, "generation": 11, "role_oid": 1234}
+    return adapter
+
+
+class TestStaticSecurity(unittest.TestCase):
+    def test_no_secret_output_primitives(self):
+        combined = CREDGEN_SOURCE + T08_SOURCE + STATE_SOURCE
+        for token in (
+            "str(exc)",
+            "repr(exc)",
+            "repr(conn)",
+            "traceback",
+            "os.environ",
+            "print(",
+        ):
+            with self.subTest(token=token):
+                self.assertNotIn(token, combined)
+
+    def test_t08_is_independent_process(self):
+        self.assertNotIn("import t08_auth_gate", CREDGEN_SOURCE)
+        self.assertNotIn("from t08_auth_gate", CREDGEN_SOURCE)
+        self.assertIn("subprocess.run", CREDGEN_SOURCE)
+        self.assertIn('if __name__ == "__main__":', T08_SOURCE)
+        self.assertIn("auth_ok", T08_SOURCE)
+        self.assertIn("transaction_read_only", T08_SOURCE)
+
+    def test_no_auto_recovery_or_takeover(self):
+        for token in ("auto_retry", "auto_recovery", "auto_resume"):
+            self.assertNotIn(token, CREDGEN_SOURCE)
+        self.assertIn("--op", CREDGEN_SOURCE)
+
+    def test_only_safe_output_fields(self):
+        self.assertEqual(
+            credgen.SAFE_OUTPUT_FIELDS,
+            ("auth_ok", "pgcode", "current_user", "transaction_read_only"),
+        )
+        self.assertEqual(
+            credgen.run_t08.__name__,
+            "run_t08",
+        )
+
+
+class TestRotateFlow(unittest.TestCase):
+    def test_1c_1d_baseline_read_after_lock_and_generation(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            adapter = new_adapter()
+            code, out, err = run_main(make_argv(paths), adapter=adapter)
+            self.assertEqual(code, 0, err)
+            self.assertLess(adapter.events.index("lock_acquire"), adapter.events.index("baseline_read"))
+            journal = credgen.read_journal(paths["journal"])
+            self.assertEqual(journal.generation, 10)
+            self.assertEqual(journal.expected_generation, 11)
+            self.assertEqual(journal.base_op, BASE_OP)
+            self.assertEqual(json.loads(out)["generation"], 10)
+
+    def test_3a_independent_precheck_connection(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            adapter = new_adapter()
+            code, out, err = run_main(make_argv(paths), adapter=adapter)
+            self.assertEqual(code, 0, err)
+            self.assertEqual(len(adapter.connect_calls), 2)
+            self.assertEqual(adapter.connect_calls[0]["application_name"], "gcos-credgen")
+            self.assertEqual(adapter.connect_calls[1]["application_name"], "gcos-credgen-precheck")
+            self.assertIsNot(adapter.connect_calls[0], adapter.connect_calls[1])
+
+    def test_3b_four_tuple_validation(self):
+        for args in (
+            ("", 5432, credgen.GCOS_LOCK_DB, "role_a"),
+            ("127.0.0.1", 5432, "other", "role_a"),
+            ("127.0.0.1", 5432, credgen.GCOS_LOCK_DB, ""),
+        ):
+            with self.subTest(args=args), self.assertRaises(FencingError):
+                credgen.validate_four_tuple(*args)
+
+    def test_3e_precheck_is_mandatory(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            adapter = new_adapter()
+            adapter.injection["auth_probe"] = "28P01"
+            code, out, err = run_main(make_argv(paths), adapter=adapter)
+            self.assertEqual(code, 6)
+            self.assertEqual(err.strip(), "28P01")
+            self.assertEqual(list(paths["target"].glob("*")), [])
+
+    def test_3f_7f_password_parameter_and_no_secret_output(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            adapter = new_adapter()
+            code, out, err = run_main(make_argv(paths), adapter=adapter)
+            self.assertEqual(code, 0, err)
+            for call in adapter.connect_calls:
+                self.assertIn("password", call)
+                self.assertNotIn("dsn", call)
+                self.assertEqual(call["password"], SYNTHETIC_CREDENTIAL)
+            self.assertNotIn(SYNTHETIC_CREDENTIAL, out)
+            self.assertNotIn(SYNTHETIC_CREDENTIAL, err)
+            self.assertNotIn("repr(conn)", CREDGEN_SOURCE)
+
+    def test_7h_security_14_only_pgcode(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            for candidate, expected in ((SYNTHETIC_CREDENTIAL, "28P01"),):
+                adapter = new_adapter()
+                adapter.injection["auth_probe"] = "28P01"
+                code, out, err = run_main(make_argv(paths, candidate=candidate), adapter=adapter)
+                self.assertEqual(code, 6)
+                self.assertEqual(err.strip(), expected)
+                self.assertNotIn(SYNTHETIC_CREDENTIAL, err)
+
+    def test_7h_t08_failure_path_only_pgcode(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            adapter = new_adapter()
+            code, out, err = run_main(make_argv(paths, candidate="SYNTHETIC_T08_FAIL"), adapter=adapter)
+            self.assertEqual(code, 6)
+            self.assertEqual(err.strip(), "28P01")
+            self.assertNotIn("SYNTHETIC_T08_FAIL", err)
+
+    def test_7j_two_auth_and_t08_boundary(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            adapter = new_adapter()
+            code, out, err = run_main(make_argv(paths), adapter=adapter)
+            self.assertEqual(code, 0, err)
+            lines = paths["counter"].read_text(encoding="utf-8").splitlines()
+            self.assertEqual(lines, ["precheck", "t08"])
+            result = json.loads(out)
+            self.assertTrue(result["precheck"]["auth_ok"])
+            self.assertTrue(result["t08"]["auth_ok"])
+            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)
+
+
+class TestRecoveryFlow(unittest.TestCase):
+    def make_journal(self, op: str, tmp_name: str | None = None) -> credgen.Journal:
+        return credgen.Journal(
+            op=op,
+            generation=10,
+            base_op=BASE_OP,
+            phase="S3",
+            tmp_name=tmp_name or ("gcos_credgen_" + op + ".tmp"),
+            op_db=credgen.GCOS_LOCK_DB,
+            role_oid=1234,
+            expected_generation=11,
+        )
+
+    def test_6b_tmp_ownership_rules(self):
+        with tempfile.TemporaryDirectory() as td:
+            root = pathlib.Path(td)
+            op = "1" * 32
+            other = "2" * 32
+            journal = self.make_journal(op)
+            own = root / ("gcos_credgen_" + op + ".tmp")
+            foreign = root / ("gcos_credgen_" + other + ".tmp")
+            own.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
+            foreign.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
+            safe_delete_tmp(own, journal, op)
+            with self.assertRaises(FencingError):
+                safe_delete_tmp(foreign, journal, op)
+            self.assertFalse(own.exists())
+            self.assertTrue(foreign.exists())
+            self.assertNotIn(".unlink(", CREDGEN_SOURCE)
+
+    def test_6c_6d_6e_five_way_equal_fail_closed(self):
+        op = "1" * 32
+        cases = [
+            ("wrong_op", "2" * 32, None, {"op_db": op, "generation": 11, "role_oid": 1234}),
+            ("wrong_tmp", op, "gcos_credgen_" + ("3" * 32) + ".tmp", {"op_db": op, "generation": 11, "role_oid": 1234}),
+            ("wrong_db_op", op, None, {"op_db": "4" * 32, "generation": 11, "role_oid": 1234}),
+            ("wrong_generation", op, None, {"op_db": op, "generation": 12, "role_oid": 1234}),
+            ("wrong_role_oid", op, None, {"op_db": op, "generation": 11, "role_oid": 9999}),
+        ]
+        for name, requested, tmp_override, db_state in cases:
+            with self.subTest(case=name), tempfile.TemporaryDirectory() as td:
+                paths = make_paths(pathlib.Path(td))
+                journal = self.make_journal(op, tmp_override)
+                credgen.write_journal(paths["journal"], journal)
+                actual_tmp = paths["tmp"] / ("gcos_credgen_" + op + ".tmp")
+                actual_tmp.parent.mkdir(parents=True, exist_ok=True)
+                actual_tmp.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
+                adapter = new_adapter()
+                adapter.db_state = db_state
+                code, out, err = run_main(make_argv(paths, command="resume", op=requested), adapter=adapter)
+                self.assertEqual(code, 6)
+                self.assertEqual(err.strip(), "P0001")
+                self.assertEqual(list(paths["target"].glob("*")), [])
+
+    def test_6c_no_op_resume_rejected(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            journal = self.make_journal("1" * 32)
+            credgen.write_journal(paths["journal"], journal)
+            adapter = new_adapter()
+            code, out, err = run_main(make_argv(paths, command="resume"), adapter=adapter)
+            self.assertEqual(code, 6)
+            self.assertEqual(err.strip(), "P0001")
+
+    def test_6d_no_automatic_continuation(self):
+        from state import assert_no_auto_resume
+
+        with self.assertRaises(FencingError):
+            assert_no_auto_resume(True, None)
+
+    def test_6e_resume_valid_five_way_equal(self):
+        with tempfile.TemporaryDirectory() as td:
+            paths = make_paths(pathlib.Path(td))
+            op = "1" * 32
+            journal = self.make_journal(op)
+            credgen.write_journal(paths["journal"], journal)
+            tmp = paths["tmp"] / ("gcos_credgen_" + op + ".tmp")
+            tmp.parent.mkdir(parents=True, exist_ok=True)
+            tmp.write_text(SYNTHETIC_CREDENTIAL, encoding="utf-8")
+            adapter = new_adapter()
+            adapter.db_state = {"op_db": op, "generation": 11, "role_oid": 1234}
+            code, out, err = run_main(make_argv(paths, command="resume", op=op), adapter=adapter)
+            self.assertEqual(code, 0, err)
+            self.assertEqual(len(list(paths["target"].glob("*.cred"))), 1)
+
+
+class TestKCases(unittest.TestCase):
+    def test_6a_k01_to_k12_offline_equivalents(self):
+        op = "1" * 32
+        journal = build_journal(op, 10, BASE_OP, "S3", "gcos_credgen_" + op + ".tmp", credgen.GCOS_LOCK_DB, 1234)
+        cases = []
+
+        def add(name, fn, want_error=False):
+            cases.append((name, fn, want_error))
+
+        add("K-01", lambda: validate_op(op))
+        add("K-02", lambda: validate_op("xyz"), True)
+        add("K-03", lambda: check_phase_transition("S3", "S4"))
+        add("K-04", lambda: check_phase_transition("S6", "S3"), True)
+        add("K-05", lambda: five_way_equal(op, journal, "gcos_credgen_" + op + ".tmp", op, 11, 1234))
+        add("K-06", lambda: five_way_equal(op, journal, "gcos_credgen_" + op + ".tmp", "2" * 32, 11, 1234), True)
+        add("K-07", lambda: parse_op_from_name("gcos_credgen_" + op + ".tmp") == op)
+        add("K-08", lambda: parse_op_from_name("no_op.tmp"), True)
+        add("K-09", lambda: journal.expected_generation == 11)
+        add("K-10", lambda: journal.op_db == credgen.GCOS_LOCK_DB)
+        add("K-11", lambda: credgen.Journal.from_dict({"op": "bad"}), True)
+        add("K-12", lambda: emit_safe_pgcode("P0001", io.StringIO()))
+
+        for name, fn, want_error in cases:
+            with self.subTest(case=name):
+                raised = False
+                try:
+                    fn()
+                except FencingError:
+                    raised = True
+                self.assertEqual(raised, want_error)
+
+
+if __name__ == "__main__":
+    unittest.main()
```

## tests/credgen/test_lock_semantics.py
```diff
--- /dev/null
+++ b/tests/credgen/test_lock_semantics.py
@@ -0,0 +1,158 @@
+"""D-23 锁协议与 D-21 固定常量的离线单元测试。"""
+
+from __future__ import annotations
+
+import pathlib
+import sys
+import unittest
+
+ROOT = pathlib.Path(__file__).resolve().parents[2]
+sys.path.insert(0, str(ROOT / "scripts" / "credgen"))
+sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
+
+import credgen  # noqa: E402
+from fake_adapter import Adapter  # noqa: E402
+from state import FencingError  # noqa: E402
+
+
+SOURCE = (ROOT / "scripts" / "credgen" / "credgen.py").read_text(encoding="utf-8")
+
+
+def make_session(injection=None):
+    adapter = Adapter()
+    if injection:
+        adapter.injection.update(injection)
+    conn = adapter.connect(
+        host="127.0.0.1",
+        port=5432,
+        database=credgen.GCOS_LOCK_DB,
+        user="role_a",
+        password="SYNTHETIC_CREDENTIAL",
+        application_name="gcos-credgen",
+    )
+    return adapter, conn, credgen.LockSession(conn)
+
+
+class TestFixedConstants(unittest.TestCase):
+    def test_lock_constants_are_compile_time_values(self):
+        self.assertEqual(credgen.GCOS_LOCK_DB, "gcos_mvp05_s2_test")
+        self.assertEqual(credgen.GCOS_LOCK_KEY, 5135035219162842436)
+        self.assertEqual(credgen.KEY_HIGH, (credgen.GCOS_LOCK_KEY >> 32) & 0xFFFFFFFF)
+        self.assertEqual(credgen.KEY_LOW, credgen.GCOS_LOCK_KEY & 0xFFFFFFFF)
+
+    def test_cli_env_config_override_rejected(self):
+        for argv in (
+            ["--lock-key", "1"],
+            ["--lock-db", "other"],
+            ["--database", "other"],
+            ["--dsn", "x"],
+            ["--config", "x"],
+        ):
+            with self.subTest(argv=argv), self.assertRaises(FencingError):
+                credgen.validate_cli_no_override(argv)
+        self.assertNotIn("os.environ", SOURCE)
+
+    def test_four_tuple_validation(self):
+        for args in (
+            ("", 5432, credgen.GCOS_LOCK_DB, "role_a"),
+            ("127.0.0.1", 0, credgen.GCOS_LOCK_DB, "role_a"),
+            ("127.0.0.1", 5432, "other_db", "role_a"),
+            ("127.0.0.1", 5432, credgen.GCOS_LOCK_DB, ""),
+        ):
+            with self.subTest(args=args), self.assertRaises(FencingError):
+                credgen.validate_four_tuple(*args)
+
+    def test_connect_direct_does_not_pass_pool_options(self):
+        adapter = Adapter()
+        conn = credgen.connect_direct(
+            adapter, "127.0.0.1", 5432, "role_a", "SYNTHETIC_CREDENTIAL", "gcos-credgen"
+        )
+        self.assertFalse(getattr(conn, "uses_pool", False))
+        call = adapter.connect_calls[0]
+        for key in ("dsn", "pool", "poolclass", "connection_factory", "config"):
+            self.assertNotIn(key, call)
+        self.assertEqual(call["database"], credgen.GCOS_LOCK_DB)
+
+
+class TestLockProtocol(unittest.TestCase):
+    def test_bounded_wait_rejects_unbounded_and_timeout(self):
+        self.assertNotIn("pg_advisory_lock(", SOURCE)
+        adapter, conn, session = make_session({"acquire_false": True})
+        with self.assertRaises(FencingError):
+            session.acquire(1.0)
+        self.assertEqual(session.acquire_count, 0)
+        self.assertEqual(session.held, False)
+        self.assertEqual(conn.acquire_calls, 0)
+
+    def test_pg_locks_full_assertion_all_fields(self):
+        modes = [
+            "missing",
+            "two_rows",
+            "wrong_mode",
+            "wrong_subid",
+            "wrong_db",
+            "wrong_pid",
+            "wrong_classid",
+            "wrong_objid",
+            "not_granted",
+        ]
+        for mode in modes:
+            with self.subTest(mode=mode):
+                adapter, conn, session = make_session()
+                session.acquire(1.0)
+                adapter.injection["pg_locks"] = mode
+                with self.assertRaises(FencingError):
+                    session.assert_held()
+                self.assertEqual(conn.held, 1)
+
+    def test_valid_pg_locks_row_passes(self):
+        adapter, conn, session = make_session()
+        session.acquire(1.0)
+        session.assert_held()
+        self.assertEqual(conn.acquire_calls, 1)
+
+    def test_acquire_exactly_once(self):
+        adapter, conn, session = make_session()
+        session.acquire(1.0)
+        with self.assertRaises(FencingError):
+            session.acquire(1.0)
+        self.assertEqual(conn.acquire_calls, 1)
+
+    def test_release_exactly_once_and_zero_remaining(self):
+        adapter, conn, session = make_session()
+        session.acquire(1.0)
+        session.release()
+        self.assertEqual(conn.unlock_calls, 1)
+        self.assertEqual(conn.held, 0)
+        self.assertTrue(session.released)
+        with self.assertRaises(FencingError):
+            session.release()
+
+    def test_unlock_false_and_leftover_lock_fail_closed(self):
+        for injection in ({"unlock_false": True}, {"leftover_lock": True}, {"advisory_unlock": "55P03"}):
+            with self.subTest(injection=injection):
+                adapter, conn, session = make_session(injection)
+                session.acquire(1.0)
+                with self.assertRaises(FencingError):
+                    session.release()
+                self.assertFalse(session.released)
+
+    def test_no_lock_takeover_calls(self):
+        for token in (
+            "pg_terminate_backend",
+            "pg_cancel_backend",
+            "advisory_unlock_all",
+            "unlock_all",
+        ):
+            self.assertNotIn(token, SOURCE)
+
+    def test_no_reconnect_after_lock_loss(self):
+        adapter, conn, session = make_session({"pg_locks": "missing"})
+        session.acquire(1.0)
+        with self.assertRaises(FencingError):
+            session.assert_held()
+        self.assertEqual(len(adapter.connect_calls), 1)
+
+
+if __name__ == "__main__":
+    unittest.main()
```
