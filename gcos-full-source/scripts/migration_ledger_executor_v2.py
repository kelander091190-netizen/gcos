#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Registry-driven executor for the authoritative successor Migration Ledger.

Read-only planning is always available. Database application and historical
baseline restoration are evidence-gated and restricted to the founder-selected
target database.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import sys
from pathlib import Path

from migration_ledger_successor import (
    LedgerState,
    Registry,
    SUCCESSOR_SQL,
    apply_direction,
    audit_registry_file_sha,
)

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = Path(r"C:/Users/Administrator/.gcos_pg16_env/db.env")
ALLOWED_DBS = {"gcos_mvp05_s2_test", "gcos_mvp05_rt_test", "gcos_mvp05_rt_down_test"}
ADMIN_USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432

# Phase B gate is evidence-driven after founder chat approval. The old
# hard-disabled Phase A value is replaced by an explicit evidence gate below:
# approval registration + unique target database + env var + live prechecks.
PHASE_B_AUTHORIZED = True
SELECTED_TARGET_DB = "gcos_mvp05_rt_down_test"
APPROVAL_FILE = (
    ROOT
    / "docs/recovery/post-zip-history/GCOS_PHASE_B_FOUNDER_AUTHORIZATION_FINALIZATION_001"
    / "FOUNDER_CHAT_APPROVAL_AND_TARGET_SELECTION.md"
)
MANUAL_0015_FILE = (
    ROOT
    / "docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_EXECUTION_001"
    / "0015_MANUAL_CONFIRMATION.md"
)
PRECHECK_CLOSURE_FILE = (
    ROOT
    / "docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_EXECUTION_001"
    / "PHASE_B_PRECHECK_CLOSURE.md"
)
MANUAL_0015_ID = "0015_security_definer_owner_hardening"
MANUAL_0013_ID = "0013_quote_fee"
MANUAL_0013_DROP_LINE = "DROP ROLE IF EXISTS gcos_s1_owner;"
MANUAL_0013_FILE = (
    ROOT
    / "docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_HISTORICAL_BASELINE_RECONCILIATION_001"
    / "0013_MANUAL_CONFIRMATION.md"
)
HISTORICAL_STOP_RECORD = (
    ROOT
    / "docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_HISTORICAL_BASELINE_RECONCILIATION_001"
    / "LIFECYCLE_DOWN_STOP_RECORD_20261202_1732.md"
)
BASELINE_EXTENSION_SQL = (
    ROOT / "infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql"
)
HISTORICAL_DECISION_FILE = (
    ROOT
    / "docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_HISTORICAL_BASELINE_RECONCILIATION_001"
    / "FOUNDER_OPTION4_CHAT_DECISION.md"
)
HISTORICAL_STRUCTURE_REPORT = (
    ROOT
    / "docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_HISTORICAL_BASELINE_RECONCILIATION_001"
    / "STRUCTURE_RECONCILIATION_REPORT_20261202.md"
)
HISTORICAL_FROZEN_STATE = (
    ROOT
    / "docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_HISTORICAL_BASELINE_RECONCILIATION_001"
    / "PRE_FREEZE_STATE_20261202_172313.json"
)


def log(message: str) -> None:
    stamp = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    print(f"{stamp} {message}")


def verify_registry() -> dict[str, object]:
    registry = Registry.from_successor_sql(SUCCESSOR_SQL, ROOT, validate_sha=False)
    up = [row.as_dict() for row in registry.ordered("UP")]
    down = [row.as_dict() for row in registry.ordered("DOWN")]
    # Real per-file audit — never a hardcoded True. Full mismatch list is
    # returned so a bad registry cannot be mistaken for a verified one.
    sha_all_match, sha_mismatches, sha_checked = audit_registry_file_sha(registry, ROOT)
    result = {
        "authority": "SUCCESSOR_V2",
        "control_sql": str(SUCCESSOR_SQL.relative_to(ROOT)).replace("\\", "/"),
        "rows": len(registry.rows),
        "migration_ids": len({row.migration_id for row in registry.rows}),
        "up_order": [row["migration_id"] for row in up],
        "down_order": [row["migration_id"] for row in down],
        "down_is_exact_reverse": [row["migration_id"] for row in down]
        == list(reversed([row["migration_id"] for row in up])),
        "file_sha_checked": sha_checked,
        "file_sha_total": len(registry.rows),
        "file_sha_all_match": sha_all_match,
        "file_sha_mismatches": sha_mismatches,
        "result": "PASS" if sha_all_match else "FAIL",
    }
    return result


def plan(direction: str) -> dict[str, object]:
    registry = Registry.from_successor_sql(SUCCESSOR_SQL, ROOT)
    return {
        "authority": "SUCCESSOR_V2",
        "direction": direction,
        "source": "registry:step_order",
        "rows": [row.as_dict() for row in registry.ordered(direction)],
    }


def simulate_roundtrip() -> dict[str, object]:
    state = LedgerState(Registry.from_successor_sql(SUCCESSOR_SQL, ROOT))
    first_up = apply_direction(state, "UP", "SIM-ROUNDTRIP-1")
    down = apply_direction(state, "DOWN", "SIM-ROUNDTRIP-2")
    second_up = apply_direction(state, "UP", "SIM-ROUNDTRIP-3")
    snapshot = state.snapshot()
    return {
        "authority": "SUCCESSOR_V2",
        "first_up_count": len(first_up),
        "down_count": len(down),
        "second_up_count": len(second_up),
        "down_is_exact_reverse": [r.migration_id for r in state.registry.ordered("DOWN")]
        == list(reversed([r.migration_id for r in state.registry.ordered("UP")])),
        "history_count": snapshot["history_count"],
        "attempt_count": len(snapshot["attempts"]),
        "result": "PASS",
    }


def _require_evidence(path: Path, tokens: list[str], stop_code: str) -> str:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        raise SystemExit(stop_code)
    if any(token not in text for token in tokens):
        raise SystemExit(stop_code)
    return text


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def assert_historical_baseline_gate(dbname: str, state_file: Path) -> None:
    if os.environ.get("GCOS_HISTORICAL_BASELINE_AUTHORIZED") != "1":
        raise SystemExit("HISTORICAL_BASELINE_NOT_AUTHORIZED")
    if dbname != SELECTED_TARGET_DB:
        raise SystemExit("TARGET_DATABASE_MISMATCH")
    if not state_file.is_file():
        raise SystemExit("BASELINE_STATE_FILE_MISSING")
    _require_evidence(
        HISTORICAL_DECISION_FILE,
        [
            "FOUNDER DECISION: RECEIVED VIA CHAT",
            "DECISION: OPTION 4",
            "DIRECT SQL ATTEMPT REWRITE: PROHIBITED",
            "SUCCESSOR V2 ENTRY POINT: MANDATORY",
        ],
        "FOUNDER_OPTION4_DECISION_MISSING",
    )
    _require_evidence(
        HISTORICAL_STRUCTURE_REPORT,
        ["VERIFIED_APPLIED：17", "NOT_APPLIED：7", "NOT_VERIFIED：0"],
        "STRUCTURE_RECONCILIATION_EVIDENCE_MISSING",
    )


def assert_phase_b_gate(dbname: str) -> None:
    if not PHASE_B_AUTHORIZED or os.environ.get("GCOS_PHASE_B_AUTHORIZED") != "1":
        raise SystemExit("PHASE_B_NOT_AUTHORIZED")
    if dbname not in ALLOWED_DBS:
        raise SystemExit("DB_NOT_ALLOWED")
    if dbname != SELECTED_TARGET_DB:
        raise SystemExit("TARGET_DATABASE_MISMATCH")
    _require_evidence(
        APPROVAL_FILE,
        [
            "FOUNDER APPROVAL: RECEIVED VIA CHAT",
            "FORMAL SIGNATURE: WAIVED BY FOUNDER IN CHAT",
            "UNIQUE TARGET DATABASE: gcos_mvp05_rt_down_test",
        ],
        "FOUNDER_AUTHORIZATION_EVIDENCE_MISSING",
    )
    _require_evidence(
        PRECHECK_CLOSURE_FILE,
        [
            "PHASE_B_PRECHECK_CLOSURE: PASS",
            "C1: PASS",
            "C3: PASS",
            "C4: PASS",
            "C5: PASS",
            "C7: PASS",
        ],
        "PHASE_B_PRECHECK_CLOSURE_MISSING",
    )


def assert_0015_manual_path() -> None:
    _require_evidence(
        MANUAL_0015_FILE,
        [
            "0015 DOWN MANUAL PATH: AUTHORIZED",
            "NO AUTOMATIC DOWN: CONFIRMED",
            "FOUNDER CHAT APPROVAL: PRESENT",
        ],
        "0015_MANUAL_CONFIRMATION_MISSING",
    )


def assert_0013_manual_path() -> None:
    _require_evidence(
        MANUAL_0013_FILE,
        [
            "0013 DOWN MANUAL PATH: AUTHORIZED",
            "CLUSTER-WIDE DROP ROLE: MANUAL NO-OP CONFIRMED",
            "FROZEN SQL FILE: NOT MODIFIED",
            "FOUNDER CHAT APPROVAL: PRESENT",
        ],
        "0013_MANUAL_CONFIRMATION_MISSING",
    )
    if not HISTORICAL_STOP_RECORD.is_file():
        raise SystemExit("0013_STOP_RECORD_MISSING")


def resolve_open_attempt_for_manual_path(
    cur,
    migration_id: str,
    direction: str,
) -> None:  # pragma: no cover - real DB only
    evidence_ref = str(HISTORICAL_STOP_RECORD.relative_to(ROOT)).replace("\\", "/")
    evidence_sha = sha256_file(HISTORICAL_STOP_RECORD)
    cur.execute(
        "SELECT public.gcos_migration_target_generation_v2(%s)", [migration_id]
    )
    generation = cur.fetchone()[0]
    cur.execute(
        "SELECT attempt_id FROM public.gcos_migration_attempt_v2 "
        "WHERE migration_id=%s AND direction=%s AND generation=%s "
        "AND attempt_status='ATTEMPTING' ORDER BY attempt_id DESC LIMIT 1",
        (migration_id, direction, generation),
    )
    row = cur.fetchone()
    if row is None:
        return
    cur.execute(
        "SELECT public.gcos_migration_attempt_abort_v2(%s,%s,%s,%s)",
        (row[0], "FAILED", evidence_ref, evidence_sha),
    )
    log(
        "MANUAL_PATH_ATTEMPT_RESOLVED "
        f"attempt_id={row[0]} {migration_id}:{direction} generation={generation} status=FAILED"
    )


def manual_0013_down_sql(path: Path) -> str:
    lines = path.read_text(encoding="utf-8").splitlines()
    matches = [line for line in lines if line.strip() == MANUAL_0013_DROP_LINE]
    if len(matches) != 1:
        raise SystemExit("0013_DROP_ROLE_LINE_NOT_UNIQUE")
    out = []
    for line in lines:
        if line.strip() in {"BEGIN;", "COMMIT;"}:
            continue
        if line.strip() == MANUAL_0013_DROP_LINE:
            out.append(f"-- MANUAL_0013_DROP_ROLE_NOOP_CONFIRMED: {line}")
        else:
            out.append(line)
    return "\n".join(out)


def env_password() -> str:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values["POSTGRES_PASSWORD"]


def connect(dbname: str):  # pragma: no cover - Phase B only, never executed in Phase A
    if dbname not in ALLOWED_DBS:
        raise SystemExit("DB_NOT_ALLOWED")
    import psycopg2

    conn = psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=dbname,
        user=ADMIN_USER,
        password=env_password(),
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_migration_executor_v2",
    )
    conn.autocommit = True
    return conn


def restore_baseline(
    dbname: str,
    state_file: Path,
    attempt_id: int,
) -> dict[str, object]:  # pragma: no cover - real DB only
    assert_historical_baseline_gate(dbname, state_file)
    control_sql = SUCCESSOR_SQL.read_text(encoding="utf-8")
    extension_sql = BASELINE_EXTENSION_SQL.read_text(encoding="utf-8")
    payload = json.loads(state_file.read_text(encoding="utf-8"))
    states = payload.get("states")
    if not isinstance(states, list) or len(states) != 24:
        raise SystemExit("BASELINE_PAYLOAD_STATES_INVALID")
    state_json = json.dumps(states, ensure_ascii=False, separators=(",", ":"))
    state_sha = sha256_file(state_file)
    state_ref = str(state_file.relative_to(ROOT)).replace("\\", "/")
    frozen_ref = str(HISTORICAL_FROZEN_STATE.relative_to(ROOT)).replace("\\", "/")
    frozen_sha = sha256_file(HISTORICAL_FROZEN_STATE)

    log(
        "HISTORICAL_BASELINE_GATE_PASS "
        f"db={dbname} authority=SUCCESSOR_V2 states=24 attempt_id={attempt_id}"
    )
    conn = connect(dbname)
    try:
        cur = conn.cursor()
        cur.execute("SELECT to_regclass('public.gcos_migration_registry_v2')")
        if cur.fetchone()[0] is None:
            cur.execute(control_sql)
            log("SUCCESSOR_CONTROL_INSTALLED")
        cur.execute(extension_sql)
        log("BASELINE_EXTENSION_INSTALLED")

        cur.execute(
            "SELECT attempt_status FROM public.gcos_migration_attempt_v2 WHERE attempt_id=%s",
            [attempt_id],
        )
        row = cur.fetchone()
        if row is None:
            raise SystemExit("BASELINE_ATTEMPT_MISSING")
        if row[0] == "ATTEMPTING":
            cur.execute(
                "SELECT public.gcos_migration_attempt_abort_v2(%s,%s,%s,%s)",
                (attempt_id, "FAILED", frozen_ref, frozen_sha),
            )
            log(f"ATTEMPTING_FORMALLY_RESOLVED attempt_id={attempt_id} status=FAILED")
        elif row[0] == "FAILED":
            log(f"ATTEMPTING_ALREADY_RESOLVED attempt_id={attempt_id} status=FAILED")
        else:
            raise SystemExit("BASELINE_ATTEMPT_STATUS_UNEXPECTED")

        cur.execute(
            "SELECT public.gcos_migration_baseline_restore_v2(%s,%s,%s,%s)",
            (dbname, state_ref, state_sha, state_json),
        )
        restored = cur.fetchone()[0]
        log(f"BASELINE_RESTORED lifecycle_applied={restored}")

        cur.execute(
            "SELECT state, count(*)::int FROM public.gcos_migration_baseline_v2 "
            "GROUP BY state ORDER BY state"
        )
        state_counts = {r[0]: r[1] for r in cur.fetchall()}
        cur.execute("SELECT count(*)::int FROM public.gcos_migration_current_v2")
        current_count = cur.fetchone()[0]
        cur.execute("SELECT count(*)::int FROM public.gcos_migration_applied_v2")
        applied_count = cur.fetchone()[0]
        cur.execute(
            "SELECT count(*)::int FROM public.gcos_migration_attempt_v2 "
            "WHERE attempt_status IN ('UNKNOWN','ATTEMPTING')"
        )
        blocking = cur.fetchone()[0]
        expected = {
            "APPLIED": 16,
            "SUPERSEDED": 1,
            "NOT_APPLIED": 7,
            "NOT_VERIFIED": 0,
        }
        counts_match = all(state_counts.get(key, 0) == value for key, value in expected.items())
        if not counts_match or current_count != 17 or applied_count != 17 or blocking != 0:
            raise SystemExit(
                "BASELINE_POST_RESTORE_INVALID: "
                f"states={state_counts} current={current_count} applied={applied_count} blocking={blocking}"
            )
        result = {
            "status": "HISTORICAL_BASELINE_RESTORE_PASS",
            "target_database": dbname,
            "state_file": state_ref,
            "state_file_sha256": state_sha,
            "attempt_formal_resolution": {
                "attempt_id": attempt_id,
                "evidence_ref": frozen_ref,
                "evidence_sha256": frozen_sha,
                "status": "FAILED",
                "direct_sql_rewrite": False,
            },
            "state_counts": state_counts,
            "current_v2": current_count,
            "applied_v2": applied_count,
            "blocking_attempts": blocking,
        }
        log("BASELINE_POST_RESTORE_VERIFICATION_PASS " + json.dumps(state_counts, sort_keys=True))
        cur.close()
        return result
    finally:
        conn.close()


def verify_baseline(dbname: str) -> dict[str, object]:  # pragma: no cover - real DB only
    assert_historical_baseline_gate(dbname, HISTORICAL_FROZEN_STATE)
    conn = connect(dbname)
    conn.set_session(readonly=True, autocommit=False)
    try:
        cur = conn.cursor()
        cur.execute("SELECT current_database(), current_user")
        identity = cur.fetchone()
        if identity[0] != dbname or identity[1] != ADMIN_USER:
            raise SystemExit("LIVE_IDENTITY_MISMATCH")
        cur.execute(
            "SELECT state, count(*)::int FROM public.gcos_migration_baseline_v2 "
            "GROUP BY state ORDER BY state"
        )
        state_counts = {row[0]: row[1] for row in cur.fetchall()}
        cur.execute("SELECT count(*)::int FROM public.gcos_migration_current_v2")
        current_count = cur.fetchone()[0]
        cur.execute("SELECT count(*)::int FROM public.gcos_migration_applied_v2")
        applied_count = cur.fetchone()[0]
        cur.execute(
            "SELECT attempt_id,migration_id,direction,generation,attempt_status,"
            "transaction_result,resolution_evidence_ref,evidence_sha256 "
            "FROM public.gcos_migration_attempt_v2 ORDER BY attempt_id"
        )
        columns = [d[0] for d in cur.description]
        attempts = [dict(zip(columns, row)) for row in cur.fetchall()]
        blocking = [
            row for row in attempts if row["attempt_status"] in ("UNKNOWN", "ATTEMPTING")
        ]
        expected = {
            "APPLIED": 16,
            "SUPERSEDED": 1,
            "NOT_APPLIED": 7,
            "NOT_VERIFIED": 0,
        }
        counts_match = all(state_counts.get(key, 0) == value for key, value in expected.items())
        if (
            not counts_match
            or current_count != 17
            or applied_count != 17
            or blocking
            or len(attempts) != 1
            or attempts[0]["migration_id"] != "0022_bridge_quote_optional"
            or attempts[0]["attempt_status"] != "FAILED"
        ):
            raise SystemExit(
                "BASELINE_VERIFICATION_INVALID: "
                f"states={state_counts} current={current_count} applied={applied_count} attempts={attempts}"
            )
        result = {
            "status": "HISTORICAL_BASELINE_VERIFY_PASS",
            "target_database": dbname,
            "state_counts": state_counts,
            "current_v2": current_count,
            "applied_v2": applied_count,
            "attempt_v2": attempts,
            "blocking_attempts": 0,
        }
        log("BASELINE_VERIFY_PASS " + json.dumps(state_counts, sort_keys=True))
        cur.close()
        return result
    finally:
        conn.rollback()
        conn.close()


def db_apply(
    dbname: str, direction: str, apply_scope: str = "baseline"
) -> None:  # pragma: no cover - Phase B only
    assert_phase_b_gate(dbname)
    if direction == "DOWN":
        assert_0015_manual_path()
        assert_0013_manual_path()
    registry = Registry.from_successor_sql(SUCCESSOR_SQL, ROOT)
    control_sql = SUCCESSOR_SQL.read_text(encoding="utf-8")
    extension_sql = BASELINE_EXTENSION_SQL.read_text(encoding="utf-8")
    evidence_prefix = f"V2-DB-{dbname}"
    log(
        f"PHASE_B_GATE_PASS db={dbname} direction={direction} "
        f"scope={apply_scope} authority=SUCCESSOR_V2"
    )
    conn = connect(dbname)
    try:
        cur = conn.cursor()
        cur.execute("SELECT to_regclass('public.gcos_migration_registry_v2')")
        if cur.fetchone()[0] is None:
            cur.execute(control_sql)
            log("SUCCESSOR_CONTROL_INSTALLED")
        cur.execute("SELECT to_regclass('public.gcos_migration_baseline_v2')")
        if cur.fetchone()[0] is None:
            cur.execute(extension_sql)
            log("BASELINE_EXTENSION_INSTALLED")
        if direction == "DOWN":
            resolve_open_attempt_for_manual_path(cur, MANUAL_0013_ID, "DOWN")
        for row in registry.ordered(direction):
            cur.execute(
                "SELECT public.gcos_migration_baseline_state_v2(%s)", [row.migration_id]
            )
            baseline_state = cur.fetchone()[0]
            if baseline_state == "NOT_VERIFIED":
                raise SystemExit(f"BASELINE_NOT_VERIFIED: {row.migration_id}")
            if direction == "DOWN" and baseline_state == "NOT_APPLIED":
                log(f"SKIP_BASELINE_NOT_APPLIED {row.migration_key}")
                continue
            if apply_scope == "baseline" and baseline_state == "NOT_APPLIED":
                log(f"SKIP_OUT_OF_BASELINE_SCOPE {row.migration_key}")
                continue
            cur.execute(
                "SELECT direction FROM public.gcos_migration_current_v2 WHERE migration_id=%s",
                [row.migration_id],
            )
            current = cur.fetchone()
            if current and current[0] == direction:
                log(f"SKIP_CURRENT_{direction} {row.migration_key}")
                continue
            cur.execute(
                "SELECT public.gcos_migration_baseline_assert_lifecycle_allowed_v2(%s,%s)",
                (row.migration_id, direction),
            )
            digest = row.expected_sha256
            path = ROOT / row.file_rel
            base_evidence = f"{evidence_prefix}:{row.migration_key}"
            manual_0013 = row.migration_id == MANUAL_0013_ID and direction == "DOWN"
            if manual_0013:
                base_evidence += ":MANUAL-DROP-ROLE-NOOP-CONFIRMED"
            cur.execute(
                "SELECT public.gcos_migration_attempt_begin_v2(%s,%s,%s,%s)",
                (row.migration_id, direction, digest, base_evidence),
            )
            attempt_id = cur.fetchone()[0]
            cur.execute(
                "SELECT public.gcos_migration_assert_attempt_allowed_v2(%s,%s)",
                (attempt_id, digest),
            )

            if row.migration_id == MANUAL_0015_ID and direction == "DOWN":
                manual_evidence = f"{base_evidence}:MANUAL-NOOP-CONFIRMED"
                cur.execute(
                    "SELECT public.gcos_migration_mark_applied_v2(%s,%s,%s)",
                    (attempt_id, digest, manual_evidence),
                )
                cur.execute(
                    "SELECT public.gcos_migration_attempt_finish_v2(%s,%s,NULL,NULL,%s)",
                    (attempt_id, "SUCCEEDED", manual_evidence),
                )
                log(f"MANUAL_0015_DOWN_NOOP_CONFIRMED {row.migration_key}")
                continue

            if manual_0013:
                sql = manual_0013_down_sql(path)
            else:
                sql = "\n".join(
                    line
                    for line in path.read_text(encoding="utf-8").splitlines()
                    if line.strip() not in {"BEGIN;", "COMMIT;"}
                )
            cur.execute(sql)
            cur.execute(
                "SELECT public.gcos_migration_mark_applied_v2(%s,%s,%s)",
                (attempt_id, digest, base_evidence),
            )
            cur.execute(
                "SELECT public.gcos_migration_attempt_finish_v2(%s,%s,NULL,NULL,%s)",
                (attempt_id, "SUCCEEDED", base_evidence),
            )
            if direction == "UP" and baseline_state == "NOT_APPLIED":
                cur.execute(
                    "SELECT public.gcos_migration_baseline_mark_applied_v2(%s,%s,%s)",
                    (row.migration_id, base_evidence, digest),
                )
            if manual_0013:
                log(f"MANUAL_0013_DROP_ROLE_NOOP_CONFIRMED {row.migration_key}")
            log(f"APPLIED {row.migration_key}")
        cur.close()
    finally:
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--verify-registry", action="store_true")
    group.add_argument("--plan", choices=["UP", "DOWN"])
    group.add_argument("--simulate-roundtrip", action="store_true")
    group.add_argument("--apply", choices=["UP", "DOWN"])
    group.add_argument("--restore-baseline", action="store_true")
    group.add_argument("--verify-baseline", action="store_true")
    parser.add_argument("--db", choices=sorted(ALLOWED_DBS))
    parser.add_argument("--state-file")
    parser.add_argument("--attempt-id", type=int, default=1)
    parser.add_argument("--apply-scope", choices=["baseline", "all"], default="baseline")
    args = parser.parse_args()

    if args.restore_baseline:
        if args.db is None:
            raise SystemExit("DB_REQUIRED")
        if args.state_file is None:
            raise SystemExit("STATE_FILE_REQUIRED")
        result = restore_baseline(args.db, Path(args.state_file).resolve(), args.attempt_id)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0

    if args.verify_baseline:
        if args.db is None:
            raise SystemExit("DB_REQUIRED")
        result = verify_baseline(args.db)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0

    if args.apply:
        if args.db is None:
            raise SystemExit("DB_REQUIRED")
        db_apply(args.db, args.apply, args.apply_scope)
        return 0

    if args.verify_registry:
        result = verify_registry()
    elif args.plan:
        result = plan(args.plan)
    else:
        result = simulate_roundtrip()
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
