from __future__ import annotations

import hashlib
import platform
import site
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
OUT = WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B"
WHEEL = WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PYTHON_ENV_PREP_001/artifacts/wheel/psycopg2_binary-2.9.13-cp312-cp312-win_amd64.whl"
EXPECTED_WHEEL_SHA = "376ebf7d8aee4b7386b2bac31fdc27911e7e57cd0a88f1e038b8b149398ac008"

import psycopg2  # noqa: E402 — only after confirming the isolated interpreter is used


def split_hash(value: str) -> tuple[str, str]:
    value = value.upper()
    return value[:16], value[16:]


def main() -> None:
    now = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")
    libpq_int = psycopg2.__libpq_version__
    libpq_runtime = psycopg2.extensions.libpq_version()
    libpq_major = libpq_int // 10000
    libpq_tail = libpq_int % 10000
    if libpq_major >= 10:
        libpq_decoded = f"{libpq_major}.{libpq_tail}"
    else:
        libpq_decoded = f"{libpq_major}.{libpq_tail // 100}.{libpq_tail % 100}"
    wheel_sha = hashlib.sha256(WHEEL.read_bytes()).hexdigest()
    p1, p2 = split_hash(wheel_sha)
    e1, e2 = split_hash(EXPECTED_WHEEL_SHA)

    lines = [
        "GCOS PG READONLY VERIFICATION B — ENVIRONMENT CHECK",
        f"EXECUTION_TIME: {now}",
        f"PYTHON_VERSION: {platform.python_version()}",
        f"PYTHON_EXECUTABLE: {Path(sys.executable).as_posix()}",
        f"PYTHON_PREFIX: {Path(sys.prefix).as_posix()}",
        f"PYTHON_BASE_EXECUTABLE: {Path(getattr(sys, '_base_executable', '')).as_posix() if getattr(sys, '_base_executable', '') else 'UNKNOWN'}",
        f"PYTHON_BASE_PREFIX: {Path(sys.base_prefix).as_posix()}",
        f"PLATFORM: {platform.platform()}",
        f"ARCHITECTURE: {platform.machine()}",
        f"PSYCOPG2_VERSION: {psycopg2.__version__}",
        f"LIBPQ_VERSION_INT: {libpq_int}",
        f"LIBPQ_RUNTIME_INT: {libpq_runtime}",
        f"LIBPQ_DECODED: {libpq_decoded}",
        f"WHEEL_EXPECTED_SHA_PART1: {e1}",
        f"WHEEL_EXPECTED_SHA_PART2: {e2}",
        f"WHEEL_ACTUAL_SHA_PART1: {p1}",
        f"WHEEL_ACTUAL_SHA_PART2: {p2}",
        f"WHEEL_SHA_MATCH: {'YES' if wheel_sha.upper() == EXPECTED_WHEEL_SHA.upper() else 'NO'}",
        "DATABASE_CONNECTION_PERFORMED: NO",
        "PSYCOPG2_CONNECT_CALLED: NO",
    ]
    text = "\n".join(lines) + "\n"
    (OUT / "ENV_CHECK_OUTPUT.txt").write_text(text, encoding="utf-8")
    print(text, end="")


if __name__ == "__main__":
    main()
