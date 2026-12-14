#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Controlled Legacy -> V2 Migration Ledger state import.

This entry point is only for GCOS-MIGRATION-LEDGER-RECOVERY-AND-ROUNDTRIP-REPAIR-001.
It imports real committed legacy UP rows into successor V2 current/history state.
It deliberately does NOT create attempt rows and does NOT rewrite attempt status.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import sys
from pathlib import Path

import psycopg2

from migration_ledger_successor import Registry, SUCCESSOR_SQL

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = Path(r"C:/Users/Administrator/.gcos_pg16_env/db.env")
TARGET_DB = "gcos_mvp05_rt_down_test"
ADMIN_USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432
EXPECTED_LEGACY_ROWS = 24
V2_TABLES = (
    "public.gcos_migration_registry_v2",
    "public.gcos_migration_current_v2",
    "public.gcos_migration_applied_v2",
    "public.gcos_migration_attempt_v2",
)


def stamp() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def emit(log_handle, message: str) -> None:
    line = f"{stamp()} {message}"
    print(line)
    log_handle.write(line + "\n")
    log_handle.flush()


def env_password() -> str:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values["POSTGRES_PASSWORD"]


def assert_gate(dbname: str) -> None:
    if os.environ.get("GCOS_RECOVERY_IMPORT_AUTHORIZED") != "1":
        raise SystemExit("RECOVERY_IMPORT_NOT_AUTHORIZED")
    if dbname != TARGET_DB:
        raise SystemExit("TARGET_DATABASE_MISMATCH")


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rows(cursor, sql: str, params=None) -> list[dict[str, object]]:
    cursor.execute(sql, params)
    columns = [d[0] for d in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def one(cursor, sql: str, params=None):
    cursor.execute(sql, params)
    return cursor.fetchone()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", required=True, choices=[TARGET_DB])
    parser.add_argument("--evidence-dir", required=True)
    args = parser.parse_args()

    assert_gate(args.db)
    evidence_dir = Path(args.evidence_dir).resolve()
    evidence_dir.mkdir(parents=True, exist_ok=True)
    log_path = evidence_dir / "LEGACY_TO_V2_IMPORT.log"

    registry = Registry.from_successor_sql(SUCCESSOR_SQL, ROOT)
    expected_up = {
        row.migration_id: row for row in registry.rows if row.direction == "UP"
    }
    if len(expected_up) != EXPECTED_LEGACY_ROWS:
        raise SystemExit("REGISTRY_UP_COUNT_UNEXPECTED")

    conn = psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=args.db,
        user=ADMIN_USER,
        password=env_password(),
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_legacy_to_v2_import",
    )
    conn.autocommit = True
    cur = conn.cursor()

    with log_path.open("a", encoding="utf-8") as log:
        emit(log, f"LEGACY_TO_V2_IMPORT_START db={args.db} authority=SUCCESSOR_V2")
        identity = one(
            cur, "SELECT current_database(), current_user, session_user, version()"
        )
        if identity[0] != args.db or identity[1] != ADMIN_USER:
            raise SystemExit("LIVE_IDENTITY_MISMATCH")
        emit(log, f"LIVE_IDENTITY_PASS db={identity[0]} role={identity[1]}")

        existing_v2 = {
            name: one(cur, "SELECT to_regclass(%s)", [name])[0] is not None
            for name in V2_TABLES
        }
        if any(existing_v2.values()):
            emit(log, f"V2_STATE_NOT_CLEAN {json.dumps(existing_v2, sort_keys=True)}")
            raise SystemExit("V2_STATE_NOT_CLEAN")
        emit(log, "V2_TABLES_ABSENT_BEFORE_IMPORT")

        legacy = rows(
            cur,
            "SELECT migration_id,direction,file_rel,file_sha256,applied_at,"
            "transaction_result,recorded_by,evidence_ref "
            "FROM public.gcos_migration_applied ORDER BY migration_id",
        )
        if len(legacy) != EXPECTED_LEGACY_ROWS:
            emit(log, f"LEGACY_ROW_COUNT_UNEXPECTED={len(legacy)}")
            raise SystemExit("LEGACY_ROW_COUNT_UNEXPECTED")
        if len({row["migration_id"] for row in legacy}) != EXPECTED_LEGACY_ROWS:
            raise SystemExit("LEGACY_MIGRATION_ID_NOT_UNIQUE")

        mapping: list[dict[str, object]] = []
        for row in legacy:
            migration_id = row["migration_id"]
            registry_row = expected_up.get(migration_id)
            if registry_row is None:
                raise SystemExit(f"LEGACY_NOT_REGISTERED:{migration_id}")
            if row["direction"] != "UP" or row["transaction_result"] != "COMMITTED":
                raise SystemExit(f"LEGACY_NOT_COMMITTED_UP:{migration_id}")
            if row["file_rel"] != registry_row.file_rel:
                raise SystemExit(f"LEGACY_FILE_REL_MISMATCH:{migration_id}")
            if row["file_sha256"] != registry_row.expected_sha256:
                raise SystemExit(f"LEGACY_SHA_MISMATCH:{migration_id}")
            if not row["applied_at"] or not row["recorded_by"]:
                raise SystemExit(f"LEGACY_EVIDENCE_INCOMPLETE:{migration_id}")
            if not row["evidence_ref"] or not str(row["evidence_ref"]).strip():
                raise SystemExit(f"LEGACY_EVIDENCE_REF_MISSING:{migration_id}")
            path = ROOT / str(row["file_rel"])
            if not path.is_file():
                raise SystemExit(f"LEGACY_FILE_MISSING:{migration_id}")
            actual_sha = sha256_file(path)
            if actual_sha != registry_row.expected_sha256:
                raise SystemExit(f"FILE_SHA_MISMATCH:{migration_id}")
            mapping.append(
                {
                    "migration_id": migration_id,
                    "legacy": row,
                    "registry_expected_sha256": registry_row.expected_sha256,
                    "workspace_file_sha256": actual_sha,
                    "v2_target": {
                        "direction": "UP",
                        "generation": 1,
                        "file_rel": row["file_rel"],
                        "file_sha256": row["file_sha256"],
                        "applied_at": row["applied_at"],
                        "transaction_result": "COMMITTED",
                        "recorded_by": row["recorded_by"],
                        "evidence_ref": row["evidence_ref"],
                    },
                }
            )
        emit(log, f"LEGACY_EVIDENCE_VALIDATED rows={len(mapping)} mismatches=0")

        control_sql = SUCCESSOR_SQL.read_text(encoding="utf-8")
        cur.execute(control_sql)
        emit(log, "SUCCESSOR_CONTROL_INSTALLED")
        if one(cur, "SELECT count(*) FROM public.gcos_migration_registry_v2")[0] != 48:
            raise SystemExit("REGISTRY_V2_SEED_COUNT_INVALID")
        for table in V2_TABLES[1:]:
            if one(cur, f"SELECT count(*) FROM {table}")[0] != 0:
                raise SystemExit(f"V2_STATE_NOT_EMPTY:{table}")
        emit(log, "V2_EMPTY_STATE_CONFIRMED registry=48")

        conn.autocommit = False
        try:
            for item in mapping:
                target = item["v2_target"]
                values = (
                    item["migration_id"],
                    target["direction"],
                    target["generation"],
                    target["file_rel"],
                    target["file_sha256"],
                    target["applied_at"],
                    target["transaction_result"],
                    target["recorded_by"],
                    target["evidence_ref"],
                )
                cur.execute(
                    "INSERT INTO public.gcos_migration_applied_v2 "
                    "(migration_id,direction,generation,file_rel,file_sha256,"
                    "applied_at,transaction_result,recorded_by,evidence_ref) "
                    "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                    values,
                )
                cur.execute(
                    "INSERT INTO public.gcos_migration_current_v2 "
                    "(migration_id,direction,generation,file_rel,file_sha256,"
                    "applied_at,evidence_ref,recorded_by) "
                    "VALUES (%s,%s,%s,%s,%s,%s,%s,%s)",
                    (
                        item["migration_id"],
                        target["direction"],
                        target["generation"],
                        target["file_rel"],
                        target["file_sha256"],
                        target["applied_at"],
                        target["evidence_ref"],
                        target["recorded_by"],
                    ),
                )
                emit(log, f"IMPORTED {item['migration_id']}:UP generation=1")

            cur.execute("SELECT public.gcos_migration_assert_no_unknown_attempt_v2()")
            counts = {
                "registry_v2": one(
                    cur, "SELECT count(*) FROM public.gcos_migration_registry_v2"
                )[0],
                "current_v2": one(
                    cur, "SELECT count(*) FROM public.gcos_migration_current_v2"
                )[0],
                "applied_v2": one(
                    cur, "SELECT count(*) FROM public.gcos_migration_applied_v2"
                )[0],
                "attempt_v2": one(
                    cur, "SELECT count(*) FROM public.gcos_migration_attempt_v2"
                )[0],
                "legacy_applied": one(
                    cur, "SELECT count(*) FROM public.gcos_migration_applied"
                )[0],
            }
            if counts != {
                "registry_v2": 48,
                "current_v2": 24,
                "applied_v2": 24,
                "attempt_v2": 0,
                "legacy_applied": 24,
            }:
                raise SystemExit(f"POST_IMPORT_COUNT_INVALID:{counts}")
            conn.commit()
        except Exception:
            conn.rollback()
            emit(log, "IMPORT_TRANSACTION_ROLLED_BACK")
            raise

        mapping_file = evidence_dir / "LEGACY_TO_V2_IMPORT_MAPPING.json"
        mapping_doc = {
            "task": "GCOS-MIGRATION-LEDGER-RECOVERY-AND-ROUNDTRIP-REPAIR-001",
            "target_database": args.db,
            "source_truth": "public.gcos_migration_applied",
            "executor": "scripts/migration_ledger_legacy_import_v2.py",
            "generation_semantics": "legacy committed UP -> generation 1",
            "attempt_semantics": "NO_ATTEMPT_ROWS_CREATED_FOR_LEGACY_HISTORY",
            "unknown_semantics": "UNKNOWN=0 after restore; STOP attempt preserved only in separate dump",
            "imported_at": stamp(),
            "rows": mapping,
        }
        mapping_file.write_text(
            json.dumps(mapping_doc, ensure_ascii=False, indent=2, default=str) + "\n",
            encoding="utf-8",
        )
        result = {
            "status": "LEGACY_TO_V2_IMPORT_PASS",
            "counts": counts,
            "mapping_file": str(mapping_file.relative_to(ROOT)).replace("\\", "/"),
            "mapping_sha256": sha256_file(mapping_file),
            "attempt_rows_created": 0,
            "legacy_rows_changed": 0,
            "frozen_migration_files_changed": 0,
        }
        (evidence_dir / "LEGACY_TO_V2_IMPORT_RESULT.json").write_text(
            json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        emit(log, "LEGACY_TO_V2_IMPORT_PASS " + json.dumps(counts, sort_keys=True))

    cur.close()
    conn.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
