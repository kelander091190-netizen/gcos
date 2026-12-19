"""GCOS credgen 最小源码实现（关键缺陷修复版）。

固定锁常量不接受环境变量、CLI、配置文件覆盖。
本文件不直接连接数据库；生产 adapter 在 production_adapter.py，离线测试通过内部依赖注入。
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import subprocess
import sys
import uuid
from dataclasses import replace
from pathlib import Path

from production_adapter import Adapter as ProductionAdapter
from state import (
    AuthLedger,
    FencingError,
    GCOS_LOCK_DB,
    Journal,
    RecoveryEvidence,
    build_journal,
    check_phase_transition,
    emit_safe_pgcode,
    fail,
    five_way_equal,
    normalize_pgcode,
    parse_op_from_name,
    read_recovery_evidence,
    safe_delete_tmp,
    safe_error_code,
    validate_nonce,
    validate_op,
    write_recovery_evidence,
)


GCOS_LOCK_KEY = 5135035219162842436
KEY_HIGH = (GCOS_LOCK_KEY >> 32) & 0xFFFFFFFF
KEY_LOW = GCOS_LOCK_KEY & 0xFFFFFFFF
TEST_ADAPTER_PATH = Path(__file__).resolve().parents[2] / "tests" / "credgen" / "fake_adapter.py"
FORBIDDEN_CLI_PREFIXES = (
    "--lock-db", "--lock-key", "--database", "--dsn", "--config",
    "--adapter-path", "--counter-path", "--test-adapter",
)
SAFE_OUTPUT_FIELDS = ("auth_ok", "pgcode", "current_user", "transaction_read_only")
TEST_ADAPTER_ENABLED = False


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


def load_adapter():
    return ProductionAdapter()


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
    if getattr(conn, "is_direct", lambda: False)() is not True:
        fail("P0001")
    if conn.current_database() != GCOS_LOCK_DB:
        fail("P0001")
    oid = conn.database_oid()
    if isinstance(oid, bool) or not isinstance(oid, int) or oid <= 0:
        fail("P0001")
    return conn


class WindowsNamedMutex:
    NAME = "Local\\GCOS_credgen_v1"

    def __enter__(self) -> "WindowsNamedMutex":
        if os.name != "nt":
            fail("P0001")
        kernel32 = ctypes.windll.kernel32
        kernel32.CreateMutexW.restype = ctypes.c_void_p
        kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
        kernel32.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        kernel32.ReleaseMutex.argtypes = [ctypes.c_void_p]
        kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
        self.handle = kernel32.CreateMutexW(None, False, self.NAME)
        if not self.handle:
            fail("P0001")
        wait = kernel32.WaitForSingleObject(self.handle, 0)
        if wait not in (0, 0x80):
            kernel32.CloseHandle(self.handle)
            self.handle = None
            fail("55P03")
        self.acquired = True
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        if getattr(self, "acquired", False) and getattr(self, "handle", None):
            ctypes.windll.kernel32.ReleaseMutex(self.handle)
            ctypes.windll.kernel32.CloseHandle(self.handle)
            self.handle = None
            self.acquired = False


class L1Guard:
    def __enter__(self) -> "L1Guard":
        self.mutex = WindowsNamedMutex()
        self.mutex.__enter__()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.mutex.__exit__(exc_type, exc, tb)


class LockSession:
    def __init__(self, conn) -> None:
        self.conn = conn
        self.acquire_count = 0
        self.release_count = 0
        self.held = False
        self.pid = None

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
        self.pid = self.conn.backend_pid()

    def assert_held(self) -> None:
        if self.acquire_count != 1 or not self.held:
            fail("55P03")
        if self.conn.current_database() != GCOS_LOCK_DB:
            fail("P0001")
        if self.conn.backend_pid() != self.pid:
            fail("55P03")
        rows = self.conn.query_pg_locks(GCOS_LOCK_KEY)
        if not isinstance(rows, list) or len(rows) != 1:
            fail("55P03")
        row = rows[0]
        expected = {
            "locktype": "advisory",
            "objsubid": 1,
            "database": self.conn.database_oid(),
            "pid": self.pid,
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
        if self.conn.lock_count(GCOS_LOCK_KEY) != 0:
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


def commit_generation(conn, op: str, target_generation: int) -> str:
    validate_op(op)
    try:
        result = conn.commit_generation(op, target_generation)
    except BaseException as exc:
        fail(safe_error_code(exc))
        raise AssertionError("unreachable")
    if not isinstance(result, dict):
        fail("P0001")
    status = result.get("status")
    if status in ("UNKNOWN", "FAILED"):
        return status
    if status != "COMMITTED":
        fail("P0001")
    if result.get("op_db") != op or result.get("generation") != target_generation:
        fail("P0001")
    return "COMMITTED"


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


def auth_precheck(adapter, host: str, port: int, role: str, candidate_ref: str, l2_conn, ledger: AuthLedger, nonce: str) -> dict:
    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
    validate_nonce(nonce)
    new_conn = connect_direct(adapter, host, port, role, candidate_ref, "gcos-credgen-precheck")
    if new_conn is l2_conn:
        fail("P0001")
    try:
        result = new_conn.auth_probe()
    except BaseException as exc:
        fail(safe_error_code(exc))
        raise AssertionError("unreachable")
    finally:
        new_conn.close()
    if not isinstance(result, dict) or result.get("auth_ok") is not True:
        fail("28P01")
    ledger.record("precheck", nonce)
    return {
        "auth_ok": True,
        "pgcode": normalize_pgcode(result.get("pgcode", "00000")),
        "current_user": result.get("current_user", "") if isinstance(result.get("current_user", ""), str) else "",
        "transaction_read_only": bool(result.get("transaction_read_only", False)),
    }


def run_t08(host: str, port: int, role: str, target: Path, ledger_path: str | Path, nonce: str) -> dict:
    validate_four_tuple(host, port, GCOS_LOCK_DB, role)
    validate_nonce(nonce)
    t08_path = Path(__file__).with_name("t08_auth_gate.py")
    if not t08_path.is_file():
        fail("08006")
    command = [
        sys.executable, str(t08_path),
        "--host", host,
        "--port", str(port),
        "--role", role,
        "--target", str(target),
        "--ledger", str(ledger_path),
        "--nonce", nonce,
    ]
    if TEST_ADAPTER_ENABLED:
        if not TEST_ADAPTER_PATH.is_file():
            fail("08006")
        command.extend(["--test-adapter", str(TEST_ADAPTER_PATH)])
    proc = subprocess.run(command, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        lines = [line for line in proc.stderr.strip().splitlines() if line]
        fail(normalize_pgcode(lines[0] if lines else "P0001"))
    result = json.loads(proc.stdout)
    if not isinstance(result, dict):
        fail("P0001")
    if any(key not in SAFE_OUTPUT_FIELDS for key in result):
        fail("P0001")
    if result.get("auth_ok") is not True:
        fail("28P01")
    return {
        "auth_ok": True,
        "pgcode": normalize_pgcode(result.get("pgcode", "00000")),
        "current_user": result.get("current_user", "") if isinstance(result.get("current_user", ""), str) else "",
        "transaction_read_only": bool(result.get("transaction_read_only", False)),
    }


def write_journal(path: Path, journal: Journal) -> None:
    path.write_text(json.dumps(journal.to_dict(), sort_keys=True), encoding="utf-8")


def read_journal(path: Path) -> Journal:
    return Journal.from_dict(json.loads(path.read_text(encoding="utf-8")))


def record_recovery(path: str | Path, op: str, phase: str, code: object, published: bool, target: str, note: str = "") -> None:
    target_path = Path(path)
    if target_path.exists():
        return
    write_recovery_evidence(
        target_path,
        RecoveryEvidence(
            op=op,
            failed_phase=phase,
            code=normalize_pgcode(code),
            published=published,
            target=target,
            note=note,
        ),
    )


def enter_recovery(
    journal_path: str | Path,
    recovery_path: str | Path,
    journal: Journal | None,
    phase: str,
    code: object,
    published: bool,
    target: str,
    note: str = "",
) -> None:
    if journal is None:
        return
    try:
        write_journal(Path(journal_path), replace(journal, phase="S6", failed_phase=phase))
    except BaseException:
        pass
    record_recovery(recovery_path, journal.op, phase, code, published, target, note)


def cmd_rotate(args, adapter) -> dict:
    validate_four_tuple(args.host, args.port, GCOS_LOCK_DB, args.role)
    if not args.candidate_ref:
        fail("P0001")
    ledger = AuthLedger(args.auth_ledger)
    precheck_nonce = uuid.uuid4().hex
    t08_nonce = uuid.uuid4().hex
    tmp_dir = Path(args.tmp_dir)
    target_dir = Path(args.target_dir)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    target_dir.mkdir(parents=True, exist_ok=True)
    journal_path = Path(args.journal_path)
    op = None
    journal = None
    tmp_path = None
    target = None
    published = False
    phase = "S0"

    with L1Guard():
        l2_conn = connect_direct(adapter, args.host, args.port, args.role, args.candidate_ref, "gcos-credgen")
        session = LockSession(l2_conn)
        try:
            session.acquire(args.timeout)
            phase = "LOCK_ACQUIRED"
            generation, base_op, role_oid = read_baseline_after_lock(session, l2_conn)
            phase = "BASELINE_PINNED"
            op = uuid.uuid4().hex
            tmp_name = "gcos_credgen_" + op + ".tmp"
            journal = build_journal(op, generation, base_op, "S0.3", tmp_name, GCOS_LOCK_DB, role_oid)
            write_journal(journal_path, journal)
            phase = "COMMIT_PENDING"
            target_generation = generation + 1
            if commit_generation(l2_conn, op, target_generation) != "COMMITTED":
                enter_recovery(
                    args.journal_path, args.recovery_path, journal,
                    "COMMIT_RESULT_UNKNOWN", "P0001", False, "",
                    "target_generation=" + str(target_generation),
                )
                fail("P0001")
            journal = replace(journal, phase="S0.5", commit_status="COMMITTED")
            write_journal(journal_path, journal)
            phase = "JOURNAL_COMMITTED"
            tmp_path = stage_candidate(tmp_dir, op, args.candidate_ref)
            precheck = auth_precheck(adapter, args.host, args.port, args.role, args.candidate_ref, l2_conn, ledger, precheck_nonce)
            ledger.assert_precheck_once(precheck_nonce)
            session.assert_held()
            phase = "PUBLISH"
            target = publish_candidate(tmp_path, target_dir, op)
            published = True
            session.assert_held()
            phase = "T08"
            t08 = run_t08(args.host, args.port, args.role, target, args.auth_ledger, t08_nonce)
            ledger.assert_exactly(precheck_nonce, t08_nonce)
            return {"op": op, "generation": generation, "precheck": precheck, "t08": t08, "target": str(target)}
        except BaseException as exc:
            code = safe_error_code(exc)
            if journal is not None:
                if not published and tmp_path is not None and tmp_path.exists():
                    try:
                        safe_delete_tmp(tmp_path, journal, journal.op_db)
                    except FencingError:
                        pass
                enter_recovery(
                    args.journal_path, args.recovery_path, journal, phase, code,
                    published, str(target) if target else "",
                )
            raise
        finally:
            if session.held and not session.released:
                session.release()


def cmd_resume(args, adapter) -> dict:
    validate_four_tuple(args.host, args.port, GCOS_LOCK_DB, args.role)
    if not args.op:
        fail("P0001")
    validate_op(args.op)
    Path(args.tmp_dir).mkdir(parents=True, exist_ok=True)
    Path(args.target_dir).mkdir(parents=True, exist_ok=True)
    ledger = AuthLedger(args.auth_ledger)
    precheck_nonce = uuid.uuid4().hex
    t08_nonce = uuid.uuid4().hex
    journal_path = Path(args.journal_path)
    if not journal_path.is_file():
        fail("P0001")
    journal = read_journal(journal_path)
    tmp_path = Path(args.tmp_dir) / ("gcos_credgen_" + args.op + ".tmp")
    target = Path(args.target_dir) / ("src5_" + args.op + ".cred")
    published = False
    if target.exists():
        if not Path(args.recovery_path).is_file():
            record_recovery(
                args.recovery_path, args.op, "TARGET_ALREADY_EXISTS", "P0001",
                True, str(target), "no recovery evidence",
            )
            fail("P0001")
        evidence = read_recovery_evidence(args.recovery_path)
        if evidence.op != args.op or evidence.published is not True or evidence.target != str(target):
            fail("P0001")
        published = True
    phase = "S6_RESUME_CHECK" if journal.phase == "S6" else "RESUME_CHECK"
    with L1Guard():
        l2_conn = connect_direct(adapter, args.host, args.port, args.role, args.candidate_ref, "gcos-credgen-resume")
        session = LockSession(l2_conn)
        try:
            session.acquire(args.timeout)
            phase = "LOCK_ACQUIRED"
            db_state = l2_conn.read_db_state()
            if not isinstance(db_state, dict):
                fail("P0001")
            five_way_equal(
                args.op, journal, tmp_path,
                db_state.get("op_db"), db_state.get("generation"), db_state.get("role_oid"),
            )
            if journal.phase == "S6":
                if not Path(args.recovery_path).is_file():
                    fail("P0001")
                evidence = read_recovery_evidence(args.recovery_path)
                if evidence.op != args.op:
                    fail("P0001")
            else:
                check_phase_transition(journal.phase, "S3")
            if journal.commit_status == "UNKNOWN":
                enter_recovery(
                    args.journal_path, args.recovery_path, journal,
                    "COMMIT_RESULT_UNKNOWN", "P0001", published, str(target) if published else "",
                )
                fail("P0001")
            if journal.commit_status == "NOT_STARTED":
                phase = "COMMIT_PENDING"
                if commit_generation(l2_conn, args.op, journal.expected_generation) != "COMMITTED":
                    enter_recovery(
                        args.journal_path, args.recovery_path, journal,
                        phase, "P0001", False, "",
                    )
                    fail("P0001")
                journal = replace(journal, phase="S0.5", commit_status="COMMITTED")
                write_journal(journal_path, journal)
            phase = "RESUME_PRECHECK"
            precheck = auth_precheck(adapter, args.host, args.port, args.role, args.candidate_ref, l2_conn, ledger, precheck_nonce)
            ledger.assert_precheck_once(precheck_nonce)
            session.assert_held()
            if not published:
                phase = "PUBLISH"
                target = publish_candidate(tmp_path, Path(args.target_dir), args.op)
                published = True
                session.assert_held()
            phase = "T08"
            t08 = run_t08(args.host, args.port, args.role, target, args.auth_ledger, t08_nonce)
            ledger.assert_exactly(precheck_nonce, t08_nonce)
            return {"op": args.op, "generation": journal.generation, "precheck": precheck, "t08": t08, "target": str(target)}
        except BaseException as exc:
            code = safe_error_code(exc)
            enter_recovery(
                args.journal_path, args.recovery_path, journal, phase, code,
                published, str(target) if target else "",
            )
            raise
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
    common.add_argument("--auth-ledger", required=True)
    common.add_argument("--recovery-path", required=True)
    common.add_argument("--timeout", type=float, default=5.0)
    sub.add_parser("rotate", parents=[common])
    resume = sub.add_parser("resume", parents=[common])
    resume.add_argument("--op", required=True)
    return parser


def main(argv: list[str] | None = None, adapter=None) -> int:
    global TEST_ADAPTER_ENABLED
    argv = list(sys.argv[1:] if argv is None else argv)
    try:
        validate_cli_no_override(argv)
        args = build_parser().parse_args(argv)
        if adapter is None:
            adapter = load_adapter()
            TEST_ADAPTER_ENABLED = False
        else:
            TEST_ADAPTER_ENABLED = True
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
