#!/usr/bin/env python3
"""Apply an isolated V2 registry extension SQL in the R2 target database.

Asserts live identity (dbname + admin user) before executing. Credentials are
read from the controlled env file, never embedded in source/argv/logs.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import psycopg2

TARGET_DB = "gcos_refund_r2_pg16_rt_001"
ADMIN_USER = "gcos_test_admin"
ENV_FILE = Path(r"<USER_HOME>/.gcos_pg16_env/db.env")


def password() -> str:
    v = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            k, val = line.split("=", 1)
            v[k] = val
    return v["POSTGRES_PASSWORD"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    args = ap.parse_args()
    path = Path(args.file).resolve()
    digest = hashlib.sha256(path.read_bytes()).hexdigest()

    conn = psycopg2.connect(
        host="127.0.0.1", port=55432, dbname=TARGET_DB, user=ADMIN_USER,
        password=password(), sslmode="disable", connect_timeout=10,
        application_name="gcos_r2_registry_extension",
    )
    conn.autocommit = True
    cur = conn.cursor()
    cur.execute("SELECT current_database(), current_user")
    db, user = cur.fetchone()
    if db != TARGET_DB or user != ADMIN_USER:
        raise SystemExit(f"LIVE_IDENTITY_MISMATCH {db} {user}")

    cur.execute(path.read_text(encoding="utf-8"))

    cur.execute(
        "SELECT migration_id, direction, step_order, expected_sha256, enabled "
        "FROM public.gcos_migration_registry_v2 WHERE migration_id=%s ORDER BY direction",
        ("0025_refund_lifecycle",),
    )
    rows = cur.fetchall()
    cur.execute("SELECT count(*) FROM public.gcos_migration_registry_v2")
    total = cur.fetchone()[0]
    result = {
        "status": "REGISTRY_EXTENSION_APPLIED",
        "file": str(path),
        "file_sha256": digest,
        "registry_total_rows": total,
        "rows_0025": [{"migration_id": r[0], "direction": r[1], "step_order": r[2],
                       "expected_sha256": r[3], "enabled": r[4]} for r in rows],
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    cur.close()
    conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
