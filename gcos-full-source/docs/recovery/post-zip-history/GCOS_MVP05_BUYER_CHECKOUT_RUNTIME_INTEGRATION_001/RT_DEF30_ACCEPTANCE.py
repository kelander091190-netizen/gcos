#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Execute the DEF-30 acceptance SQL against the allowlisted isolated DB."""

from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from RT_MIGRATION_HARNESS import ROOT, connect  # noqa: E402

DB = "gcos_mvp05_rt_test"
SQL = ROOT / "infrastructure/db/postgres_security_acceptance_def30.sql"


def main() -> int:
    conn = connect(DB, True)
    try:
        cur = conn.cursor()
        cur.execute(
            "SELECT current_database(), current_user, inet_server_port(), current_setting('is_superuser')"
        )
        row = cur.fetchone()
        if row[0] != DB or row[1] != "gcos_test_admin" or row[2] != 5432:
            print(f"FAIL IDENTITY db={row[0]} user={row[1]} port={row[2]}")
            return 1
        print(f"PASS IDENTITY db={row[0]} user={row[1]} port={row[2]} superuser={row[3]}")

        cur.execute(
            "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
            "WHERE n.nspname='public' AND p.prosecdef"
        )
        before = cur.fetchone()[0]
        cur.execute(SQL.read_text(encoding="utf-8"))
        cur.execute(
            "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
            "WHERE n.nspname='public' AND p.prosecdef"
        )
        after = cur.fetchone()[0]
        check_label = "PASS DEF30_SQL_ASSERTIONS"
        if before != 30 or after != 30:
            check_label = f"FAIL DEF30_COUNT_DRIFT before={before} after={after}"
        print(check_label)
        print(f"SUMMARY definer_before={before} definer_after={after}")
        return 0 if check_label.startswith("PASS") else 1
    except Exception as exc:  # noqa: BLE001 - sanitized output only
        sqlstate = getattr(exc, "pgcode", None) or "PYTHON_ERROR"
        message = str(exc).splitlines()[0][:300]
        print(f"FAIL DEF30_EXECUTION sqlstate={sqlstate} message={message}")
        return 1
    finally:
        conn.close()


if __name__ == "__main__":
    sys.exit(main())
