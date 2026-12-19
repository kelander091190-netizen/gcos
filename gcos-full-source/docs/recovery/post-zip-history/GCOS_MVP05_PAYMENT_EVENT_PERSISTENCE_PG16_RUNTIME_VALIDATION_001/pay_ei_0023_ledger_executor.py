#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""0023 Pay-EI PG16 lifecycle executor using the formal V2 ledger functions.

This helper exists only for the isolated PG16 runtime validation task. It does
not modify frozen migrations or the frozen ledger control SQL. It reads the
live V2 registry, verifies the expected SHA, opens an attempt through
gcos_migration_attempt_begin_v2, executes the registered migration file, and
closes the attempt with mark_applied/attempt_finish. On an expected fail-closed
Down, the failed attempt is formally closed through attempt_finish(FAILED).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
ENV_FILE = Path("<USER_HOME>/.gcos_pg16_env/db.env")
APPROVAL_FILE = HERE / "FOUNDER_APPROVAL_REGISTRATION.md"
DB = "gcos_mvp05_rt_down_test"
USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432
MIGRATION_ID = "0023_payment_event_intake"
FILES = {
    "UP": ROOT / "infrastructure/db/0023_payment_event_intake.sql",
    "DOWN": ROOT / "infrastructure/db/0023_payment_event_intake.down.sql",
}


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def env_password() -> str:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values["POSTGRES_PASSWORD"]


def gate() -> None:
    if os.environ.get("GCOS_PAY_EI_0023_AUTHORIZED") != "1":
        raise SystemExit("PG16_0023_EXECUTION_NOT_AUTHORIZED")
    text = APPROVAL_FILE.read_text(encoding="utf-8")
    required = [
        "FOUNDER APPROVED — ISOLATED PG16 RUNTIME VALIDATION",
        "FOUNDER APPROVAL: RECEIVED VIA CHAT",
        "UNIQUE TARGET DATABASE: gcos_mvp05_rt_down_test",
    ]
    if any(token not in text for token in required):
        raise SystemExit("PG16_0023_APPROVAL_EVIDENCE_MISSING")


def connect():
    import psycopg2

    conn = psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=DB,
        user=USER,
        password=env_password(),
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_pay_ei_0023_ledger_executor",
    )
    conn.autocommit = True
    return conn


def scalar(cur, sql: str, params=None):
    cur.execute(sql, params)
    row = cur.fetchone()
    return None if row is None else row[0]


def strip_txn(sql_text: str) -> str:
    return "\n".join(
        line
        for line in sql_text.splitlines()
        if line.strip() not in {"BEGIN;", "COMMIT;"}
    )


def run(direction: str, expect_failure: bool) -> dict[str, object]:
    gate()
    path = FILES[direction]
    local_sha = sha256_file(path)
    conn = connect()
    try:
        cur = conn.cursor()
        live_db = scalar(cur, "SELECT current_database()")
        live_user = scalar(cur, "SELECT current_user")
        if live_db != DB or live_user != USER:
            raise SystemExit(f"LIVE_IDENTITY_MISMATCH db={live_db} user={live_user}")
        if scalar(cur, "SELECT count(*)::int FROM public.gcos_migration_attempt_v2 "
                       "WHERE attempt_status IN ('UNKNOWN','ATTEMPTING')") != 0:
            raise SystemExit("BLOCKING_LEDGER_ATTEMPT_PRESENT")

        reg = cur.execute(
            "SELECT expected_sha256, file_rel, enabled "
            "FROM public.gcos_migration_registry_v2 WHERE migration_key=%s",
            [f"{MIGRATION_ID}:{direction}"],
        )
        row = cur.fetchone()
        if row is None:
            raise SystemExit(f"REGISTRY_ROW_MISSING {MIGRATION_ID}:{direction}")
        expected_sha, file_rel, enabled = row
        if not enabled:
            raise SystemExit(f"REGISTRY_ROW_DISABLED {MIGRATION_ID}:{direction}")
        if expected_sha != local_sha:
            raise SystemExit(
                f"MIGRATION_SHA_MISMATCH live={expected_sha} local={local_sha}"
            )
        if file_rel != str(path.relative_to(ROOT)).replace("\\", "/"):
            raise SystemExit(f"REGISTRY_FILE_REL_MISMATCH live={file_rel}")

        current_dir = scalar(
            cur,
            "SELECT direction FROM public.gcos_migration_current_v2 WHERE migration_id=%s",
            [MIGRATION_ID],
        )
        if direction == "UP" and current_dir is not None:
            raise SystemExit(f"UP_ALREADY_CURRENT direction={current_dir}")
        if direction == "DOWN" and current_dir != "UP":
            raise SystemExit(f"DOWN_PRECONDITION_FAILED current={current_dir}")
        if direction == "DOWN":
            evidence_count = scalar(
                cur,
                "SELECT (SELECT count(*)::int FROM public.provider_event_inbox) + "
                "(SELECT count(*)::int FROM public.event_conflict_record) + "
                "(SELECT count(*)::int FROM public.payment_state_transition_audit) + "
                "(SELECT count(*)::int FROM public.recovery_audit)",
            )
            if evidence_count == 0:
                raise SystemExit("DOWN_FAIL_CLOSED_PRECONDITION_EVIDENCE_EMPTY")

        evidence_ref = f"PG16-RUNTIME:{DB}:{MIGRATION_ID}:{direction}"
        attempt_id = scalar(
            cur,
            "SELECT public.gcos_migration_attempt_begin_v2(%s,%s,%s,%s)",
            (MIGRATION_ID, direction, local_sha, evidence_ref),
        )
        scalar(
            cur,
            "SELECT public.gcos_migration_assert_attempt_allowed_v2(%s,%s)",
            (attempt_id, local_sha),
        )
        result: dict[str, object] = {
            "target_database": DB,
            "migration_id": MIGRATION_ID,
            "direction": direction,
            "attempt_id": attempt_id,
            "file_sha256": local_sha,
            "evidence_ref": evidence_ref,
        }
        try:
            cur.execute(strip_txn(path.read_text(encoding="utf-8")))
        except Exception as exc:  # noqa: BLE001 - formal FAILED closure is required
            conn.rollback()
            sqlstate = getattr(exc, "pgcode", None)
            message = str(exc).strip()
            scalar(
                cur,
                "SELECT public.gcos_migration_attempt_finish_v2(%s,%s,%s,%s,%s)",
                (attempt_id, "FAILED", sqlstate, message, evidence_ref),
            )
            result.update(
                {
                    "status": "FAILED_RECORDED",
                    "sqlstate": sqlstate,
                    "error": message,
                    "expected_failure": expect_failure,
                }
            )
            if not expect_failure:
                raise
            return result

        scalar(
            cur,
            "SELECT public.gcos_migration_mark_applied_v2(%s,%s,%s)",
            (attempt_id, local_sha, evidence_ref),
        )
        scalar(
            cur,
            "SELECT public.gcos_migration_attempt_finish_v2(%s,%s,NULL,NULL,%s)",
            (attempt_id, "SUCCEEDED", evidence_ref),
        )
        result["status"] = "APPLIED_RECORDED"
        return result
    finally:
        cur.close()
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--direction", choices=["UP", "DOWN"], required=True)
    parser.add_argument("--expect-failure", action="store_true")
    args = parser.parse_args()
    print(json.dumps(run(args.direction, args.expect_failure), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
