#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Create the allowlisted Down-verification database if it does not exist."""

from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import psycopg2  # noqa: E402

from RT_MIGRATION_HARNESS import ADMIN_USER, HOST, PORT, env_password  # noqa: E402

TARGET = "gcos_mvp05_rt_down_test"


def main() -> int:
    conn = psycopg2.connect(
        host=HOST, port=PORT, dbname="postgres", user=ADMIN_USER,
        password=env_password(), sslmode="disable", connect_timeout=10,
        application_name="gcos_rt_down_prep",
    )
    conn.autocommit = True
    try:
        cur = conn.cursor()
        cur.execute("SELECT 1 FROM pg_database WHERE datname=%s", (TARGET,))
        if cur.fetchone():
            print(f"EXISTS db={TARGET}")
        else:
            cur.execute(f'CREATE DATABASE {TARGET} OWNER gcos_test_app')
            print(f"CREATED db={TARGET}")
        cur.close()
        return 0
    except Exception as exc:  # noqa: BLE001 - sanitized output only
        sqlstate = getattr(exc, "pgcode", None) or "PYTHON_ERROR"
        message = str(exc).splitlines()[0][:300]
        print(f"FAIL DOWN_PREP sqlstate={sqlstate} message={message}")
        return 1
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())
