#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Read-only freeze of the STOPPED Migration Ledger state.

This helper does not modify the database. It records the live identity,
V2 ledger state, legacy ledger state and the schema-object presence set that
belongs to the current GCOS historical-baseline reconciliation task.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path

import psycopg2

TARGET_DB = "gcos_mvp05_rt_down_test"
ADMIN_USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432
ENV_FILE = Path(r"C:/Users/Administrator/.gcos_pg16_env/db.env")

SCHEMA_OBJECTS = (
    "public.buyer_session",
    "public.buyer_identity_link",
    "public.quote_line",
    "public.checkout_attempt",
    "public.guest_order_trust_anchor",
    "public.order_fulfillment_bridge",
    "public.cart",
    "public.cart_item",
    "public.quote",
    "public.orders",
    "public.store",
    "public.product",
)


def env_password() -> str:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values["POSTGRES_PASSWORD"]


def assert_gate(dbname: str) -> None:
    if os.environ.get("GCOS_HISTORICAL_BASELINE_AUTHORIZED") != "1":
        raise SystemExit("HISTORICAL_BASELINE_NOT_AUTHORIZED")
    if dbname != TARGET_DB:
        raise SystemExit("TARGET_DATABASE_MISMATCH")


def rows(cur, sql: str, params=None) -> list[dict[str, object]]:
    cur.execute(sql, params)
    columns = [d[0] for d in cur.description]
    return [dict(zip(columns, row)) for row in cur.fetchall()]


def scalar(cur, sql: str, params=None):
    cur.execute(sql, params)
    return cur.fetchone()[0]


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", required=True, choices=[TARGET_DB])
    parser.add_argument("--output", required=True)
    parser.add_argument("--dump", required=True)
    parser.add_argument(
        "--evidence-type",
        default="HISTORICAL_BASELINE_PRE_FREEZE_STATE",
    )
    args = parser.parse_args()

    assert_gate(args.db)
    output = Path(args.output).resolve()
    dump = Path(args.dump).resolve()
    if not dump.is_file():
        raise SystemExit("FROZEN_DUMP_MISSING")

    conn = psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=args.db,
        user=ADMIN_USER,
        password=env_password(),
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_historical_baseline_freeze",
    )
    conn.set_session(readonly=True, autocommit=False)
    cur = conn.cursor()

    try:
        cur.execute("SET LOCAL statement_timeout = '30s'")
        cur.execute("SET LOCAL lock_timeout = '5s'")
        cur.execute(
            "SELECT current_database(), current_user, session_user, version(), "
            "inet_server_addr()::text, inet_server_port()"
        )
        identity = cur.fetchone()
        if identity[0] != args.db or identity[1] != ADMIN_USER:
            raise SystemExit("LIVE_IDENTITY_MISMATCH")
        if identity[5] != 5432:
            raise SystemExit("LIVE_SERVER_PORT_MISMATCH")

        counts = {
            "registry_v2": scalar(cur, "SELECT count(*) FROM public.gcos_migration_registry_v2"),
            "current_v2": scalar(cur, "SELECT count(*) FROM public.gcos_migration_current_v2"),
            "applied_v2": scalar(cur, "SELECT count(*) FROM public.gcos_migration_applied_v2"),
            "attempt_v2": scalar(cur, "SELECT count(*) FROM public.gcos_migration_attempt_v2"),
            "legacy_applied": scalar(cur, "SELECT count(*) FROM public.gcos_migration_applied"),
        }
        states = {
            "attempt_status_counts": rows(
                cur,
                "SELECT attempt_status, count(*)::int AS n "
                "FROM public.gcos_migration_attempt_v2 GROUP BY attempt_status ORDER BY attempt_status",
            ),
            "current_direction_counts": rows(
                cur,
                "SELECT direction, generation, count(*)::int AS n "
                "FROM public.gcos_migration_current_v2 GROUP BY direction, generation ORDER BY direction, generation",
            ),
        }
        attempt_rows = rows(
            cur,
            "SELECT attempt_id,migration_id,direction,generation,file_sha256,"
            "attempt_status,transaction_result,started_at,finished_at,sqlstate,"
            "error_message,evidence_ref,operator,resolved_by,resolved_at,"
            "resolution_evidence_ref,evidence_sha256 "
            "FROM public.gcos_migration_attempt_v2 ORDER BY attempt_id",
        )
        current_rows = rows(
            cur,
            "SELECT migration_id,direction,generation,file_rel,file_sha256,"
            "applied_at,evidence_ref,recorded_by "
            "FROM public.gcos_migration_current_v2 ORDER BY migration_id",
        )
        applied_rows = rows(
            cur,
            "SELECT migration_id,direction,generation,file_rel,file_sha256,"
            "applied_at,transaction_result,recorded_by,evidence_ref "
            "FROM public.gcos_migration_applied_v2 ORDER BY migration_id,direction,generation",
        )
        object_presence = {
            name: scalar(cur, "SELECT to_regclass(%s) IS NOT NULL", [name])
            for name in SCHEMA_OBJECTS
        }
    finally:
        cur.close()
        conn.rollback()
        conn.close()

    doc = {
        "evidence_type": args.evidence_type,
        "task": "GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001",
        "captured_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "target_database": args.db,
        "database_identity": {
            "current_database": identity[0],
            "current_user": identity[1],
            "session_user": identity[2],
            "server_version": identity[3],
            "server_address": identity[4],
            "server_port": identity[5],
        },
        "frozen_dump": {
            "path": str(dump).replace("\\", "/"),
            "bytes": dump.stat().st_size,
            "sha256": sha256_file(dump),
        },
        "counts": counts,
        "states": states,
        "attempt_v2": attempt_rows,
        "current_v2": current_rows,
        "applied_v2": applied_rows,
        "schema_object_presence": object_presence,
        "read_only_guarantee": {
            "connection_read_only": True,
            "transaction_rolled_back": True,
            "direct_ledger_write": False,
            "frozen_migration_modified": False,
        },
    }
    output.write_text(json.dumps(doc, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")
    print(f"FREEZE_STATE_PASS {output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
