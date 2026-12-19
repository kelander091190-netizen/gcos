"""T-08 发布后独立认证进程入口。

本文件必须由独立进程执行；credgen.py 不导入、不内部调用本模块。
只输出 auth_ok / pgcode / current_user / transaction_read_only。
任何失败仅输出安全 SQLSTATE，不输出 usage、异常文本、DSN 或口令。
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
from pathlib import Path

from state import AuthLedger, FencingError, normalize_pgcode, validate_op


GCOS_LOCK_DB = "gcos_mvp05_s2_test"
SAFE_FALLBACK_PGCODE = "P0001"
SAFE_OUTPUT_FIELDS = ("auth_ok", "pgcode", "current_user", "transaction_read_only")


class GateError(Exception):
    """只携带白名单 SQLSTATE 的安全异常。"""

    def __init__(self, pgcode: object = None) -> None:
        self.pgcode = normalize_pgcode(pgcode)
        super().__init__(self.pgcode)


def fail(pgcode: object = None) -> None:
    raise GateError(pgcode)


def safe_error_code(exc: BaseException) -> str:
    return normalize_pgcode(getattr(exc, "pgcode", None))


def emit(code: object) -> None:
    sys.stderr.write(normalize_pgcode(code) + "\n")


class SafeArgumentParser(argparse.ArgumentParser):
    def error(self, message: str) -> None:
        fail(SAFE_FALLBACK_PGCODE)

    def exit(self, status: int = 0, message: str | None = None) -> None:
        fail(SAFE_FALLBACK_PGCODE)


def allowed_test_adapter_path() -> Path:
    return Path(__file__).resolve().parents[2] / "tests" / "credgen" / "fake_adapter.py"


def load_adapter(test_adapter_path: str | None):
    if test_adapter_path is None:
        from production_adapter import Adapter as ProductionAdapter

        return ProductionAdapter()
    path = Path(test_adapter_path).resolve()
    allowed = allowed_test_adapter_path().resolve()
    if path != allowed or not path.is_file():
        fail(SAFE_FALLBACK_PGCODE)
    spec = importlib.util.spec_from_file_location("gcos_t08_test_adapter", str(path))
    if spec is None or spec.loader is None:
        fail("08006")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    adapter = getattr(module, "Adapter", None)
    if adapter is None:
        fail("08006")
    return adapter()


def validate_args(host: str, port: int, role: str, op: str) -> None:
    if not isinstance(host, str) or not host:
        fail(SAFE_FALLBACK_PGCODE)
    if isinstance(port, bool) or not isinstance(port, int) or port < 1 or port > 65535:
        fail(SAFE_FALLBACK_PGCODE)
    if not isinstance(role, str) or not role:
        fail(SAFE_FALLBACK_PGCODE)
    validate_op(op)


def validate_ledger_path(ledger: str, target: str, op: str) -> Path:
    validate_op(op)
    expected = Path(target).parent / ("gcos_auth_" + op + ".ledger")
    if Path(ledger) != expected:
        fail(SAFE_FALLBACK_PGCODE)
    return expected


def read_credential_ref(target: str) -> str:
    path = Path(target)
    if not path.is_file():
        fail("08006")
    value = path.read_text(encoding="utf-8")
    if not value:
        fail(SAFE_FALLBACK_PGCODE)
    return value


def validate_direct_connection(conn) -> None:
    if getattr(conn, "uses_pool", False):
        fail(SAFE_FALLBACK_PGCODE)
    if getattr(conn, "is_direct", lambda: False)() is not True:
        fail(SAFE_FALLBACK_PGCODE)
    if conn.current_database() != GCOS_LOCK_DB:
        fail(SAFE_FALLBACK_PGCODE)
    oid = conn.database_oid()
    if isinstance(oid, bool) or not isinstance(oid, int) or oid <= 0:
        fail(SAFE_FALLBACK_PGCODE)


def build_parser() -> argparse.ArgumentParser:
    parser = SafeArgumentParser(prog="t08_auth_gate", add_help=False)
    parser.add_argument("--host", required=True)
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--role", required=True)
    parser.add_argument("--target", required=True)
    parser.add_argument("--op", required=True)
    parser.add_argument("--ledger", required=True)
    parser.add_argument("--nonce", required=True)
    parser.add_argument("--test-adapter", default=None)
    return parser


def run(argv: list[str] | None = None) -> dict:
    argv = list(sys.argv[1:] if argv is None else argv)
    args = build_parser().parse_args(argv)
    validate_args(args.host, args.port, args.role, args.op)
    ledger_path = validate_ledger_path(args.ledger, args.target, args.op)
    ledger = AuthLedger.open_existing(ledger_path, args.op)
    ledger.require_precheck()
    credential_ref = read_credential_ref(args.target)
    adapter = load_adapter(args.test_adapter)
    conn = adapter.connect(
        host=args.host,
        port=args.port,
        database=GCOS_LOCK_DB,
        user=args.role,
        password=credential_ref,
        application_name="gcos-t08-auth-gate",
    )
    validate_direct_connection(conn)
    try:
        result = conn.auth_probe()
    except BaseException as exc:
        fail(safe_error_code(exc))
        raise AssertionError("unreachable")
    finally:
        conn.close()
    if not isinstance(result, dict) or result.get("auth_ok") is not True:
        fail("28P01")
    ledger.record_t08_success_once(args.nonce)
    return {
        "auth_ok": True,
        "pgcode": normalize_pgcode(result.get("pgcode", "00000")),
        "current_user": result.get("current_user", "") if isinstance(result.get("current_user", ""), str) else "",
        "transaction_read_only": bool(result.get("transaction_read_only", False)),
    }


def main(argv: list[str] | None = None) -> int:
    try:
        result = run(argv)
        sys.stdout.write(json.dumps(result, sort_keys=True) + "\n")
        return 0
    except (GateError, FencingError) as exc:
        emit(getattr(exc, "pgcode", SAFE_FALLBACK_PGCODE))
        return 6
    except BaseException as exc:
        emit(safe_error_code(exc))
        return 6


if __name__ == "__main__":
    sys.exit(main())
