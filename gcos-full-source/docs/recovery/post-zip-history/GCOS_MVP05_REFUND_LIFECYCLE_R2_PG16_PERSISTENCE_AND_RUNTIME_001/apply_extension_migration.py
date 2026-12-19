#!/usr/bin/env python3
"""Apply an isolated-extension migration through the formal V2 ledger functions.

Design-only control SQL is never modified. The migration id must already be
registered in public.gcos_migration_registry_v2 by a non-authoritative
extension. Credentials are read from environment variables loaded from db.env;
no password is embedded in source, argv or logs.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path

import psycopg2

TARGET_DB = "gcos_refund_r2_pg16_rt_001"
ADMIN_USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432
EVIDENCE = (
    "docs/recovery/post-zip-history/"
    "GCOS_MVP05_REFUND_LIFECYCLE_R2_PG16_PERSISTENCE_AND_RUNTIME_001/"
    "ISOLATED_EXTENSION_REGISTRY"
)


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def connect():
    password = os.environ.get("POSTGRES_PASSWORD")
    if not password:
        raise SystemExit("POSTGRES_PASSWORD_MISSING")
    conn = psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=TARGET_DB,
        user=ADMIN_USER,
        password=password,
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_r2_extension_migration",
    )
    return conn


def sql_without_tx_control(path: Path) -> str:
    lines = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() in {"BEGIN;", "COMMIT;"}:
            continue
        lines.append(line)
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--migration-id", required=True)
    ap.add_argument("--direction", required=True, choices=["UP", "DOWN"])
    ap.add_argument("--file", required=True)
    ap.add_argument("--expected-down-error", default="")
    args = ap.parse_args()

    path = Path(args.file).resolve()
    digest = sha256_file(path)
    conn = connect()
    conn.autocommit = False
    result: dict[str, object] = {}
    try:
        cur = conn.cursor()
        cur.execute("SELECT current_database(), current_user")
        dbname, user = cur.fetchone()
        if dbname != TARGET_DB or user != ADMIN_USER:
            raise SystemExit(f"LIVE_IDENTITY_MISMATCH {dbname} {user}")

        if args.direction == "UP":
            cur.execute(
                "SELECT public.gcos_migration_attempt_begin_v2(%s,%s,%s,%s)",
                (args.migration_id, "UP", digest, EVIDENCE),
            )
            attempt_id = cur.fetchone()[0]
            cur.execute(
                "SELECT public.gcos_migration_assert_attempt_allowed_v2(%s,%s)",
                (attempt_id, digest),
            )
            cur.execute(sql_without_tx_control(path))
            cur.execute(
                "SELECT public.gcos_migration_mark_applied_v2(%s,%s,%s)",
                (attempt_id, digest, EVIDENCE),
            )
            cur.execute(
                "SELECT public.gcos_migration_attempt_finish_v2(%s,%s,NULL,NULL,%s)",
                (attempt_id, "SUCCEEDED", EVIDENCE),
            )
            conn.commit()
            result = {
                "status": "APPLIED",
                "migration_id": args.migration_id,
                "direction": "UP",
                "attempt_id": attempt_id,
                "file": str(path),
                "sha256": digest,
                "evidence_ref": EVIDENCE,
            }
        else:
            # Fail-closed DOWN: the attempt is persisted independently of the
            # expected SQL failure so the refusal is auditable.
            conn.commit()
            cur.execute(
                "SELECT public.gcos_migration_attempt_begin_v2(%s,%s,%s,%s)",
                (args.migration_id, "DOWN", digest, EVIDENCE),
            )
            attempt_id = cur.fetchone()[0]
            conn.commit()
            try:
                cur.execute(sql_without_tx_control(path))
            except Exception as exc:  # noqa: BLE001 - expected fail-closed path
                conn.rollback()
                message = str(exc)
                if args.expected_down_error and args.expected_down_error not in message:
                    raise SystemExit(f"DOWN_ERROR_UNEXPECTED: {message}")
                cur.execute(
                    "SELECT public.gcos_migration_attempt_abort_v2(%s,%s,%s,%s)",
                    (attempt_id, "FAILED", EVIDENCE, digest),
                )
                conn.commit()
                result = {
                    "status": "REFUSED_AS_EXPECTED",
                    "migration_id": args.migration_id,
                    "direction": "DOWN",
                    "attempt_id": attempt_id,
                    "file": str(path),
                    "sha256": digest,
                    "error": message.strip(),
                }
            else:
                conn.rollback()
                raise SystemExit("DOWN_UNEXPECTEDLY_SUCCEEDED")
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except Exception:
        conn.rollback()
        raise
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
