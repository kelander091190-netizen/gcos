"""T-08 发布后独立认证进程入口。

本文件必须由独立进程执行；credgen.py 不导入、不内部调用本模块。
只输出 auth_ok / pgcode / current_user / transaction_read_only。
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sys
from pathlib import Path


GCOS_LOCK_DB = "gcos_mvp05_s2_test"
SAFE_FALLBACK_PGCODE = "P0001"
SAFE_OUTPUT_FIELDS = ("auth_ok", "pgcode", "current_user", "transaction_read_only")


class GateError(Exception):
    def __init__(self, pgcode: str | None = None) -> None:
        self.pgcode = pgcode or SAFE_FALLBACK_PGCODE
        super().__init__(self.pgcode)


def fail(pgcode: str | None = None) -> None:
    raise GateError(pgcode)


def safe_error_code(exc: BaseException) -> str:
    code = getattr(exc, "pgcode", None)
    if isinstance(code, str) and code:
        return code
    return SAFE_FALLBACK_PGCODE


def emit(code: str) -> None:
    sys.stderr.write((code or SAFE_FALLBACK_PGCODE) + "\n")


def load_adapter(adapter_path: str | None):
    if not adapter_path:
        fail("08006")
    path = Path(adapter_path)
    if not path.is_file():
        fail("08006")
    spec = importlib.util.spec_from_file_location("gcos_t08_adapter", path)
    if spec is None or spec.loader is None:
        fail("08006")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    adapter = getattr(module, "Adapter", None)
    if adapter is None:
        fail("08006")
    return adapter()


def validate_args(host: str, port: int, role: str) -> None:
    if not isinstance(host, str) or not host:
        fail("P0001")
    if isinstance(port, bool) or not isinstance(port, int) or port < 1 or port > 65535:
        fail("P0001")
    if not isinstance(role, str) or not role:
        fail("P0001")


def read_credential_ref(target: str) -> str:
    path = Path(target)
    if not path.is_file():
        fail("08006")
    value = path.read_text(encoding="utf-8")
    if not value:
        fail("P0001")
    return value


def record_auth(counter_path: str | None) -> None:
    if not counter_path:
        return
    with Path(counter_path).open("a", encoding="utf-8") as handle:
        handle.write("t08\n")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="t08_auth_gate")
    parser.add_argument("--host", required=True)
    parser.add_argument("--port", required=True, type=int)
    parser.add_argument("--role", required=True)
    parser.add_argument("--target", required=True)
    parser.add_argument("--adapter-path", required=True)
    parser.add_argument("--counter-path", default=None)
    return parser


def run(argv: list[str] | None = None) -> dict:
    argv = list(sys.argv[1:] if argv is None else argv)
    args = build_parser().parse_args(argv)
    validate_args(args.host, args.port, args.role)
    credential_ref = read_credential_ref(args.target)
    adapter = load_adapter(args.adapter_path)
    conn = adapter.connect(
        host=args.host,
        port=args.port,
        database=GCOS_LOCK_DB,
        user=args.role,
        password=credential_ref,
        application_name="gcos-t08-auth-gate",
    )
    if getattr(conn, "uses_pool", False):
        fail("P0001")
    try:
        result = conn.auth_probe()
    except BaseException as exc:
        fail(safe_error_code(exc))
        raise AssertionError("unreachable")
    finally:
        conn.close()
    if not isinstance(result, dict) or result.get("auth_ok") is not True:
        fail("28P01")
    record_auth(args.counter_path)
    return {field: result.get(field) for field in SAFE_OUTPUT_FIELDS}


def main(argv: list[str] | None = None) -> int:
    try:
        result = run(argv)
        sys.stdout.write(json.dumps(result, sort_keys=True) + "\n")
        return 0
    except GateError as exc:
        emit(exc.pgcode)
        return 6
    except BaseException as exc:
        emit(safe_error_code(exc))
        return 6


if __name__ == "__main__":
    sys.exit(main())
