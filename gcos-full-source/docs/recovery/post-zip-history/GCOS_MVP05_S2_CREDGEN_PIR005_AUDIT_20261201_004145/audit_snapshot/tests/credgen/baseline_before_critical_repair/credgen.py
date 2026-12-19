"""GCOS credgen 最小离线实现。

覆盖 D-21 A、D-22、D-23、D-24 的代码路径，以及 Rev5 21 个源码关闭项。
本文件不连接数据库、不生成口令、不输出凭证；数据库通过可注入 adapter 抽象。
固定锁常量不接受环境变量、CLI、配置文件覆盖。
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import subprocess
import sys
import threading
import uuid
from pathlib import Path
from typing import Any

from state import (
    FencingError,
    Journal,
    build_journal,
    check_phase_transition,
    emit_safe_pgcode,
    fail,
    five_way_equal,
    parse_op_from_name,
    safe_delete_tmp,
    safe_error_code,
    validate_op,
)


GCOS_LOCK_DB = "gcos_mvp05_s2_test"
GCOS_LOCK_KEY = 5135035219162842436
KEY_HIGH = (GCOS_LOCK_KEY >> 32) & 0xFFFFFFFF
KEY_LOW = GCOS_LOCK_KEY & 0xFFFFFFFF

L1_LOCK = threading.Lock()
FORBIDDEN_CLI_PREFIXES = ("--lock-db", "--lock-key", "--database", "--dsn", "--config")
SAFE_OUTPUT_FIELDS = ("auth_ok", "pgcode", "current_user", "transaction_read_only")


class SafeArgumentParser(argparse.ArgumentParser):
    def error(self, message: str) -> None:
        fail("P0001")
        raise AssertionError("unreachable")


def validate_cli_no_override(argv: list[str]) -> None:
    for item in argv:
        if any(item.startswith(prefix) for prefix in FORBIDDEN_CLI_PREFIXES):
            fail("P0001")


def validate_four_tuple(host: str, port: int, database: str, role: str) -> None:
    if not isinstance(host, str) or not host:
        fail("P0001")
    if isinstance(port, bool) or not isinstance(port, int) or port < 1 or port > 65535:
        fail("P0001")
    if database != GCOS_LOCK_DB:
        fail("P0001")
    if not isinstance(role, str) or not role:
        fail("P0001")


def load_adapter(adapter_path: str | None):
    if adapter_path:
        path = Path(adapter_path)
        if not path.is_file():
            fail("08006")
        spec = importlib.util.spec_from_file_location("gcos_credgen_adapter", path)
        if spec is None or spec.loader is None:
            fail("08006")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        adapter = getattr(module, "Adapter", None)
        if adapter is None:
            fail("08006")
        return adapter()
    try:
        import psycopg2  # noqa: F401
    except ImportError:
        fail("08006")
    fail("P0001")
    raise AssertionError("unreachable")


def connect_direct(adapter, host: str, port: int, role: str, password: str, application_name: str):
    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
    if not isinstance(password, str) or not password:
        fail("P0001")
    conn = adapter.connect(
        host=host,
        port=port,
        database=GCOS_LOCK_DB,
        user=role,
        password=password,
        application_name=application_name,
    )
    if getattr(conn, "uses_pool", False):
        fail("P0001")
    return conn


class L1Guard:
    def __enter__(self) -> "L1Guard":
        if not L1_LOCK.acquire(blocking=False):
            fail("55P03")
        self.acquired = True
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        if getattr(self, "acquired", False):
            L1_LOCK.release()
            self.acquired = False


class LockSession:
    def __init__(self, conn) -> None:
        self.conn = conn
        self.acquire_count = 0
        self.release_count = 0
        self.held = False

    def acquire(self, timeout_seconds: float) -> None:
        if self.acquire_count != 0 or self.held:
            fail("55P03")
        try:
            ok = self.conn.try_advisory_lock(GCOS_LOCK_KEY, timeout_seconds)
        except BaseException as exc:
            fail(safe_error_code(exc))
            raise AssertionError("unreachable")
        if ok is not True:
            fail("55P03")
        self.acquire_count = 1
        self.held = True

    def assert_held(self) -> None:
        if self.acquire_count != 1 or not self.held:
            fail("55P03")
        rows = self.conn.query_pg_locks(GCOS_LOCK_KEY)
        if not isinstance(rows, list) or len(rows) != 1:
            fail("55P03")
        row = rows[0]
        expected = {
            "locktype": "advisory",
            "objsubid": 1,
            "database": self.conn.current_database_oid(),
            "pid": self.conn.backend_pid(),
            "granted": True,
            "mode": "ExclusiveLock",
            "classid": KEY_HIGH,
            "objid": KEY_LOW,
        }
        for key, value in expected.items():
            if row.get(key) != value:
                fail("55P03")

    def release(self) -> None:
        if self.release_count != 0 or not self.held:
            fail("55P03")
        try:
            ok = self.conn.advisory_unlock(GCOS_LOCK_KEY)
        except BaseException as exc:
            fail(safe_error_code(exc))
            raise AssertionError("unreachable")
        if ok is not True:
            fail("55P03")
        remaining = self.conn.lock_count(GCOS_LOCK_KEY)
        if remaining != 0:
            fail("55P03")
        self.release_count = 1
        self.held = False

    @property
    def released(self) -> bool:
        return self.release_count == 1


def read_baseline_after_lock(session: LockSession, conn) -> tuple[int, str, int]:
    if session.acquire_count != 1 or not session.held:
        fail("55P03")
    session.assert_held()
    baseline = conn.read_baseline()
    if not isinstance(baseline, tuple) or len(baseline) != 3:
        fail("P0001")
    generation, base_op, role_oid = baseline
    if isinstance(generation, bool) or not isinstance(generation, int) or generation < 0:
        fail("P0001")
    validate_op(base_op)
    if isinstance(role_oid, bool) or not isinstance(role_oid, int) or role_oid < 0:
        fail("P0001")
    return generation, base_op, role_oid


def stage_candidate(tmp_dir: str | Path, op: str, candidate_ref: str) -> Path:
    validate_op(op)
    if not isinstance(candidate_ref, str) or not candidate_ref:
        fail("P0001")
    directory = Path(tmp_dir)
    tmp_path = directory / ("gcos_credgen_" + op + ".tmp")
    tmp_path.write_text(candidate_ref, encoding="utf-8")
    return tmp_path


def publish_candidate(tmp_path: str | Path, target_dir: str | Path, op: str) -> Path:
    validate_op(op)
    path = Path(tmp_path)
    if parse_op_from_name(path.name) != op:
        fail("P0001")
    target = Path(target_dir) / ("src5_" + op + ".cred")
    os.replace(path, target)
    return target


def record_auth(counter_path: str | Path | None, kind: str) -> None:
    if counter_path is None:
        return
    if kind not in ("precheck", "t08"):
        fail("P0001")
    with Path(counter_path).open("a", encoding="utf-8") as handle:
        handle.write(kind + "\n")


def auth_precheck(adapter, host: str, port: int, role: str, candidate_ref: str, l2_conn, counter_path=None) -> dict:
    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
    new_conn = connect_direct(adapter, host, port, role, candidate_ref, "gcos-credgen-precheck")
    if new_conn is l2_conn:
        fail("P0001")
    try:
        result = new_conn.auth_probe()
    except BaseException as exc:
        code = safe_error_code(exc)
        fail(code)
        raise AssertionError("unreachable")
    finally:
        new_conn.close()
    if not isinstance(result, dict) or result.get("auth_ok") is not True:
        fail("28P01")
    record_auth(counter_path, "precheck")
    return {
        "auth_ok": True,
        "pgcode": result.get("pgcode", "00000"),
        "current_user": result.get("current_user", ""),
        "transaction_read_only": bool(result.get("transaction_read_only", False)),
    }


def run_t08(adapter_path: str | None, host: str, port: int, role: str, target: Path, counter_path=None) -> dict:
    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
    t08_path = Path(__file__).with_name("t08_auth_gate.py")
    if not t08_path.is_file():
        fail("08006")
    command = [
        sys.executable,
        str(t08_path),
        "--host", host,
        "--port", str(port),
        "--role", role,
        "--target", str(target),
    ]
    if adapter_path:
        command.extend(["--adapter-path", adapter_path])
    if counter_path:
        command.extend(["--counter-path", str(counter_path)])
    proc = subprocess.run(command, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        code = proc.stderr.strip().splitlines()[0] if proc.stderr.strip() else "P0001"
        fail(code)
    result = json.loads(proc.stdout)
    if not isinstance(result, dict):
        fail("P0001")
    return {field: result.get(field) for field in SAFE_OUTPUT_FIELDS}


def write_journal(path: Path, journal: Journal) -> None:
    path.write_text(json.dumps(journal.to_dict(), sort_keys=True), encoding="utf-8")


def read_journal(path: Path) -> Journal:
    return Journal.from_dict(json.loads(path.read_text(encoding="utf-8")))


def cmd_rotate(args, adapter) -> dict:
    validate_four_tuple(args.host, args.port, GCOS_LOCK_DB, args.role)
    if args.candidate_ref is None or not args.candidate_ref:
        fail("P0001")
    tmp_dir = Path(args.tmp_dir)
    target_dir = Path(args.target_dir)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    target_dir.mkdir(parents=True, exist_ok=True)

    with L1Guard():
        l2_conn = connect_direct(adapter, args.host, args.port, args.role, args.candidate_ref, "gcos-credgen")
        session = LockSession(l2_conn)
        try:
            session.acquire(args.timeout)
            session.assert_held()
            generation, base_op, role_oid = read_baseline_after_lock(session, l2_conn)
            op = uuid.uuid4().hex
            tmp_name = "gcos_credgen_" + op + ".tmp"
            journal = build_journal(op, generation, base_op, "S0.5", tmp_name, GCOS_LOCK_DB, role_oid)
            write_journal(Path(args.journal_path), journal)
            tmp_path = stage_candidate(tmp_dir, op, args.candidate_ref)
            precheck = auth_precheck(adapter, args.host, args.port, args.role, args.candidate_ref, l2_conn, args.counter_path)
            session.assert_held()
            target = publish_candidate(tmp_path, target_dir, op)
            session.assert_held()
            t08 = run_t08(args.adapter_path, args.host, args.port, args.role, target, args.counter_path)
            return {
                "op": op,
                "generation": generation,
                "precheck": precheck,
                "t08": t08,
                "target": str(target),
            }
        finally:
            if session.held and not session.released:
                session.release()


def cmd_resume(args, adapter) -> dict:
    validate_four_tuple(args.host, args.port, GCOS_LOCK_DB, args.role)
    if args.op is None:
        fail("P0001")
    journal_path = Path(args.journal_path)
    journal_exists = journal_path.is_file()
    if not journal_exists:
        fail("P0001")
    validate_op(args.op)
    tmp_path = Path(args.tmp_dir) / ("gcos_credgen_" + args.op + ".tmp")
    Path(args.target_dir).mkdir(parents=True, exist_ok=True)
    with L1Guard():
        l2_conn = connect_direct(adapter, args.host, args.port, args.role, args.candidate_ref, "gcos-credgen-resume")
        session = LockSession(l2_conn)
        try:
            session.acquire(args.timeout)
            session.assert_held()
            db_state = l2_conn.read_db_state()
            if not isinstance(db_state, dict):
                fail("P0001")
            five_way_equal(
                args.op,
                journal=read_journal(journal_path),
                tmp_path=tmp_path,
                db_op=db_state.get("op_db"),
                db_generation=db_state.get("generation"),
                db_role_oid=db_state.get("role_oid"),
            )
            check_phase_transition(read_journal(journal_path).phase, "S3")
            precheck = auth_precheck(adapter, args.host, args.port, args.role, args.candidate_ref, l2_conn, args.counter_path)
            session.assert_held()
            target = publish_candidate(tmp_path, Path(args.target_dir), args.op)
            session.assert_held()
            t08 = run_t08(args.adapter_path, args.host, args.port, args.role, target, args.counter_path)
            return {
                "op": args.op,
                "generation": read_journal(journal_path).generation,
                "precheck": precheck,
                "t08": t08,
                "target": str(target),
            }
        finally:
            if session.held and not session.released:
                session.release()


def build_parser() -> argparse.ArgumentParser:
    parser = SafeArgumentParser(prog="credgen")
    sub = parser.add_subparsers(dest="command", required=True, parser_class=SafeArgumentParser)
    common = SafeArgumentParser(add_help=False)
    common.add_argument("--host", required=True)
    common.add_argument("--port", required=True, type=int)
    common.add_argument("--role", required=True)
    common.add_argument("--tmp-dir", required=True)
    common.add_argument("--target-dir", required=True)
    common.add_argument("--journal-path", required=True)
    common.add_argument("--candidate-ref", required=True)
    common.add_argument("--adapter-path", default=None)
    common.add_argument("--counter-path", default=None)
    common.add_argument("--timeout", type=float, default=5.0)
    rotate = sub.add_parser("rotate", parents=[common])
    resume = sub.add_parser("resume", parents=[common])
    resume.add_argument("--op", required=True)
    return parser


def main(argv: list[str] | None = None, adapter=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    try:
        validate_cli_no_override(argv)
        args = build_parser().parse_args(argv)
        if adapter is None:
            adapter = load_adapter(args.adapter_path)
        if args.command == "rotate":
            result = cmd_rotate(args, adapter)
        elif args.command == "resume":
            result = cmd_resume(args, adapter)
        else:
            fail("P0001")
        sys.stdout.write(json.dumps(result, sort_keys=True) + "\n")
        return 0
    except FencingError as exc:
        emit_safe_pgcode(exc.pgcode)
        return 6
    except BaseException as exc:
        emit_safe_pgcode(safe_error_code(exc))
        return 6


if __name__ == "__main__":
    sys.exit(main())
