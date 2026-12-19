#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PAY-EI PG16 runtime concurrency test: operation_control -> operation_attempt."""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path

import psycopg2

ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
DB = "gcos_mvp05_rt_down_test"
USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432
OP_ID = "pg16-op-001"


def env_password() -> str:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values["POSTGRES_PASSWORD"]


def connect():
    return psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=DB,
        user=USER,
        password=env_password(),
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_pay_ei_pg16_concurrency",
    )


def main() -> int:
    ready = threading.Event()
    result: dict[str, object] = {}
    errors: list[str] = []

    def worker(name: str, hold_seconds: float, is_holder: bool) -> None:
        conn = connect()
        conn.autocommit = False
        started = time.monotonic()
        try:
            cur = conn.cursor()
            cur.execute("SELECT current_database(), current_user")
            identity = cur.fetchone()
            if identity != (DB, USER):
                raise RuntimeError(f"identity mismatch: {identity}")
            cur.execute(
                "SELECT operation_id FROM public.operation_control "
                "WHERE operation_id=%s FOR UPDATE",
                [OP_ID],
            )
            if cur.fetchone() is None:
                raise RuntimeError("operation_control fixture missing")
            if is_holder:
                ready.set()
                time.sleep(hold_seconds)
            cur.execute(
                "SELECT attempt_id FROM public.operation_attempt "
                "WHERE operation_id=%s AND generation=1 FOR UPDATE",
                [OP_ID],
            )
            if cur.fetchone() is None:
                raise RuntimeError("operation_attempt fixture missing")
            conn.commit()
            result[name] = round(time.monotonic() - started, 3)
        except Exception as exc:  # noqa: BLE001
            conn.rollback()
            errors.append(f"{name}: {exc}")
        finally:
            conn.close()

    t1 = threading.Thread(target=worker, args=("holder", 1.5, True))
    t2 = threading.Thread(target=worker, args=("waiter", 0.0, False))
    t1.start()
    if not ready.wait(timeout=10):
        errors.append("holder did not acquire operation_control lock")
    t2.start()
    t1.join(timeout=20)
    t2.join(timeout=20)
    if t1.is_alive() or t2.is_alive():
        errors.append("worker thread did not complete")

    output = {
        "status": "PASS" if not errors and result.get("waiter", 0) >= 1.0 else "FAIL",
        "target_database": DB,
        "operation_id": OP_ID,
        "lock_order": "operation_control -> operation_attempt",
        "elapsed_seconds": result,
        "errors": errors,
    }
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0 if output["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
