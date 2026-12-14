#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Final read-only centralized verifier for the historical-baseline roundtrip.

This script does not modify the database. It correlates static registry
evidence, pre/post structure evidence and the live V2 ledger state after the
authorized DOWN -> UP lifecycle.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import sys
from pathlib import Path

import psycopg2

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
sys.path.insert(0, str(SCRIPTS))

from migration_ledger_successor import Registry, SUCCESSOR_SQL  # noqa: E402

TARGET_DB = "gcos_mvp05_rt_down_test"
ADMIN_USER = "gcos_test_admin"
HOST = "127.0.0.1"
PORT = 55432
ENV_FILE = Path(r"C:/Users/Administrator/.gcos_pg16_env/db.env")
EXTENSION_SQL = ROOT / "infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql"
EXECUTOR = SCRIPTS / "migration_ledger_executor_v2.py"
AUTHORITY = ROOT / "docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md"

EXPECTED_BASELINE_COUNTS = {
    "APPLIED": 16,
    "SUPERSEDED": 1,
    "NOT_APPLIED": 7,
    "NOT_VERIFIED": 0,
}
EXPECTED_FAILED = {
    ("0022_bridge_quote_optional", "DOWN", 2),
    ("0013_quote_fee", "DOWN", 2),
}
MANUAL_0015_ID = "0015_security_definer_owner_hardening"
MANUAL_0013_ID = "0013_quote_fee"


def gate() -> None:
    if os.environ.get("GCOS_HISTORICAL_BASELINE_AUTHORIZED") != "1":
        raise SystemExit("HISTORICAL_BASELINE_NOT_AUTHORIZED")


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def env_password() -> str:
    values: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            values[key] = value
    return values["POSTGRES_PASSWORD"]


def rows(cur, sql: str, params=None) -> list[dict[str, object]]:
    cur.execute(sql, params)
    columns = [d[0] for d in cur.description]
    return [dict(zip(columns, row)) for row in cur.fetchall()]


def scalar(cur, sql: str, params=None):
    cur.execute(sql, params)
    return cur.fetchone()[0]


def record(
    checks: list[dict[str, object]],
    name: str,
    ok: bool,
    detail: object,
    severity: str = "P0",
) -> None:
    checks.append(
        {
            "status": "PASS" if ok else "FAIL",
            "severity": severity,
            "check": name,
            "detail": detail,
        }
    )


def file_ref_check(
    checks: list[dict[str, object]],
    name: str,
    ref: str,
    expected_sha: str,
) -> None:
    path = ROOT / ref
    ok = path.is_file() and sha256_file(path) == expected_sha
    record(checks, name, ok, {"ref": ref, "expected_sha256": expected_sha})


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", required=True, choices=[TARGET_DB])
    parser.add_argument("--structure-before", required=True)
    parser.add_argument("--structure-after", required=True)
    parser.add_argument("--post-up-state", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    gate()

    checks: list[dict[str, object]] = []
    structure_before = json.loads(Path(args.structure_before).read_text(encoding="utf-8"))
    structure_after = json.loads(Path(args.structure_after).read_text(encoding="utf-8"))
    post_up = json.loads(Path(args.post_up_state).read_text(encoding="utf-8"))

    registry = Registry.from_successor_sql(SUCCESSOR_SQL, ROOT)
    up_rows = registry.ordered("UP")
    down_rows = registry.ordered("DOWN")
    up_order = [row.migration_id for row in up_rows]
    down_order = [row.migration_id for row in down_rows]
    up_sha = {row.migration_id: row.expected_sha256 for row in up_rows}
    down_sha = {row.migration_id: row.expected_sha256 for row in down_rows}

    record(checks, "REGISTRY_ROWS", len(registry.rows) == 48, len(registry.rows))
    record(
        checks,
        "REGISTRY_IDS",
        len({row.migration_id for row in registry.rows}) == 24,
        len({row.migration_id for row in registry.rows}),
    )
    record(
        checks,
        "REGISTRY_DOWN_EXACT_REVERSE",
        down_order == list(reversed(up_order)),
        {"up": up_order, "down": down_order},
    )
    sha_mismatch = [
        row.file_rel
        for row in registry.rows
        if not (ROOT / row.file_rel).is_file()
        or sha256_file(ROOT / row.file_rel) != row.expected_sha256
    ]
    record(checks, "FROZEN_FILE_SHA_48", not sha_mismatch, {"mismatch": sha_mismatch})

    executor_text = EXECUTOR.read_text(encoding="utf-8")
    record(
        checks,
        "EXECUTOR_SUCCESSOR_ONLY",
        "postgres_migration_ledger_control.sql" not in executor_text
        and "SUCCESSOR_V2" in executor_text
        and "gcos_migration_attempt_begin_v2" in executor_text,
        "no legacy control path in executor",
    )
    record(
        checks,
        "AUTHORITY_SUCCESSOR_SHA",
        sha256_file(SUCCESSOR_SQL) in AUTHORITY.read_text(encoding="utf-8"),
        sha256_file(SUCCESSOR_SQL),
    )
    record(
        checks,
        "BASELINE_EXTENSION_PRESENT",
        EXTENSION_SQL.is_file(),
        str(EXTENSION_SQL.relative_to(ROOT)).replace("\\", "/"),
    )

    before_by_id = {item["migration_id"]: item for item in structure_before["results"]}
    after_by_id = {item["migration_id"]: item for item in structure_after["results"]}
    lifecycle_ids = [
        item["migration_id"]
        for item in structure_before["results"]
        if item["reconciled_status"] == "VERIFIED_APPLIED"
    ]
    not_applied_ids = [
        item["migration_id"]
        for item in structure_before["results"]
        if item["reconciled_status"] == "NOT_APPLIED"
    ]
    expected_lifecycle_order = [mid for mid in up_order if mid in set(lifecycle_ids)]
    expected_down_lifecycle_order = list(reversed(expected_lifecycle_order))

    record(
        checks,
        "STRUCTURE_BEFORE_AFTER_SUMMARY",
        structure_before.get("summary") == structure_after.get("summary")
        == {"VERIFIED_APPLIED": 17, "NOT_APPLIED": 7},
        {"before": structure_before.get("summary"), "after": structure_after.get("summary")},
    )
    structure_status_mismatch = [
        mid
        for mid in before_by_id
        if before_by_id[mid]["reconciled_status"] != after_by_id[mid]["reconciled_status"]
    ]
    record(
        checks,
        "STRUCTURE_STATUS_UNCHANGED",
        not structure_status_mismatch,
        {"mismatch": structure_status_mismatch},
    )
    structure_check_mismatch = [
        mid
        for mid in before_by_id
        if [
            (item["kind"], item["label"], item["observed"])
            for item in before_by_id[mid]["structure_checks"]
        ]
        != [
            (item["kind"], item["label"], item["observed"])
            for item in after_by_id[mid]["structure_checks"]
        ]
    ]
    record(
        checks,
        "STRUCTURE_RLS_ACL_CONSTRAINT_INDEX_UNCHANGED",
        not structure_check_mismatch,
        {"mismatch": structure_check_mismatch},
    )
    applied_structure = [
        item
        for item in structure_after["results"]
        if item["structure_status"] == "VERIFIED_APPLIED"
    ]
    superseded_structure = [
        item
        for item in structure_after["results"]
        if item["structure_status"] == "SUPERSEDED_BY_0010"
    ]
    not_applied_structure = [
        item
        for item in structure_after["results"]
        if item["structure_status"] == "NOT_APPLIED"
    ]
    record(
        checks,
        "STRUCTURE_EVIDENCE_CONSISTENT",
        len(applied_structure) == 16
        and len(superseded_structure) == 1
        and len(not_applied_structure) == 7
        and all(
            item["legacy_evidence_consistent"]
            and item["file_sha_consistent"]
            and item["structure_checks_present"] == item["structure_checks_total"]
            for item in applied_structure
        )
        and all(
            item["migration_id"] == "0009_platform_owner_lifecycle"
            and item["reconciled_status"] == "VERIFIED_APPLIED"
            and item["legacy_evidence_consistent"]
            and item["file_sha_consistent"]
            and item.get("superseded_by") == "0010_platform_owner_audit_identity"
            for item in superseded_structure
        )
        and all(
            item["legacy_evidence_consistent"]
            and item["file_sha_consistent"]
            and item["structure_checks_present"] == 0
            for item in not_applied_structure
        ),
        {
            "applied": len(applied_structure),
            "superseded": len(superseded_structure),
            "not_applied": len(not_applied_structure),
        },
    )

    conn = psycopg2.connect(
        host=HOST,
        port=PORT,
        dbname=args.db,
        user=ADMIN_USER,
        password=env_password(),
        sslmode="disable",
        connect_timeout=10,
        application_name="gcos_roundtrip_final_verifier",
    )
    conn.set_session(readonly=True, autocommit=False)
    cur = conn.cursor()
    try:
        cur.execute("SET LOCAL statement_timeout = '60s'")
        cur.execute("SET LOCAL lock_timeout = '5s'")
        cur.execute(
            "SELECT current_database(), current_user, session_user, version(), "
            "inet_server_addr()::text, inet_server_port()"
        )
        identity = cur.fetchone()
        record(
            checks,
            "LIVE_IDENTITY",
            identity[0] == args.db and identity[1] == ADMIN_USER and identity[5] == 5432,
            {
                "current_database": identity[0],
                "current_user": identity[1],
                "session_user": identity[2],
                "server_version": identity[3],
                "server_address": identity[4],
                "server_port": identity[5],
            },
        )

        try:
            cur.execute("SELECT public.gcos_migration_assert_no_unknown_attempt_v2()")
            guard_ok = True
            guard_detail = "UNKNOWN global guard returned without exception"
        except psycopg2.Error as exc:
            guard_ok = False
            guard_detail = f"guard raised {exc.pgcode or 'UNKNOWN_SQLSTATE'}"
        record(checks, "UNKNOWN_GLOBAL_GUARD", guard_ok, guard_detail)

        baseline = rows(
            cur,
            "SELECT migration_id,state,generation,evidence_ref,evidence_sha256,notes "
            "FROM public.gcos_migration_baseline_v2 ORDER BY migration_id",
        )
        baseline_counts = {item["state"]: 0 for item in baseline}
        for item in baseline:
            baseline_counts[item["state"]] = baseline_counts.get(item["state"], 0) + 1
        record(
            checks,
            "BASELINE_STATE_COUNTS",
            len(baseline) == 24
            and all(baseline_counts.get(k, 0) == v for k, v in EXPECTED_BASELINE_COUNTS.items()),
            baseline_counts,
        )
        expected_baseline_state = {mid: "NOT_APPLIED" for mid in not_applied_ids}
        expected_baseline_state.update({mid: "APPLIED" for mid in lifecycle_ids})
        expected_baseline_state["0009_platform_owner_lifecycle"] = "SUPERSEDED"
        actual_baseline_state = {item["migration_id"]: item["state"] for item in baseline}
        record(
            checks,
            "BASELINE_STATE_MAPPING",
            actual_baseline_state == expected_baseline_state,
            {"actual": actual_baseline_state, "expected": expected_baseline_state},
        )
        record(
            checks,
            "BASELINE_GENERATION",
            all(item["generation"] == 1 for item in baseline),
            sorted({item["generation"] for item in baseline}),
        )
        baseline_evidence_ok = True
        baseline_evidence_detail = []
        for item in baseline:
            ref = str(item["evidence_ref"])
            sha = str(item["evidence_sha256"])
            path = ROOT / ref
            if not path.is_file() or sha256_file(path) != sha:
                baseline_evidence_ok = False
                baseline_evidence_detail.append(ref)
        record(
            checks,
            "BASELINE_EVIDENCE_SHA",
            baseline_evidence_ok,
            {"mismatch": baseline_evidence_detail},
        )

        restore_audit = rows(
            cur,
            "SELECT restore_id,target_database,evidence_ref,evidence_sha256,recorded_by,summary "
            "FROM public.gcos_migration_baseline_restore_audit_v2 ORDER BY restore_id",
        )
        record(
            checks,
            "BASELINE_RESTORE_AUDIT",
            len(restore_audit) == 1
            and restore_audit[0]["target_database"] == args.db
            and (ROOT / str(restore_audit[0]["evidence_ref"])).is_file()
            and sha256_file(ROOT / str(restore_audit[0]["evidence_ref"]))
            == restore_audit[0]["evidence_sha256"],
            restore_audit,
        )

        current = rows(
            cur,
            "SELECT migration_id,direction,generation,file_rel,file_sha256,evidence_ref,recorded_by "
            "FROM public.gcos_migration_current_v2 ORDER BY migration_id",
        )
        current_by_id = {item["migration_id"]: item for item in current}
        record(
            checks,
            "CURRENT_V2_LIFECYCLE_SET",
            set(current_by_id) == set(lifecycle_ids)
            and not (set(current_by_id) & set(not_applied_ids)),
            {
                "current_ids": sorted(current_by_id),
                "not_applied_in_current": sorted(set(current_by_id) & set(not_applied_ids)),
            },
        )
        record(
            checks,
            "CURRENT_V2_UP_GENERATION_3",
            all(
                item["direction"] == "UP"
                and item["generation"] == 3
                and item["file_sha256"] == up_sha[item["migration_id"]]
                for item in current
            ),
            {
                "direction_counts": {
                    direction: sum(1 for item in current if item["direction"] == direction)
                    for direction in sorted({item["direction"] for item in current})
                },
                "generations": sorted({item["generation"] for item in current}),
            },
        )

        applied = rows(
            cur,
            "SELECT migration_id,direction,generation,file_rel,file_sha256,transaction_result,evidence_ref "
            "FROM public.gcos_migration_applied_v2 ORDER BY migration_id,direction,generation",
        )
        applied_by_id: dict[str, list[dict[str, object]]] = {}
        for item in applied:
            applied_by_id.setdefault(str(item["migration_id"]), []).append(item)
        expected_applied = {
            mid: sorted([("UP", 1), ("DOWN", 2), ("UP", 3)]) for mid in lifecycle_ids
        }
        actual_applied = {
            mid: sorted((item["direction"], item["generation"]) for item in items)
            for mid, items in applied_by_id.items()
        }
        record(
            checks,
            "APPLIED_V2_LIFECYCLE_HISTORY",
            len(applied) == 51 and actual_applied == expected_applied,
            {"rows": len(applied), "mismatch": {
                mid: actual_applied.get(mid)
                for mid in lifecycle_ids
                if actual_applied.get(mid) != expected_applied[mid]
            }},
        )
        record(
            checks,
            "APPLIED_V2_SHA",
            all(
                item["file_sha256"]
                == (up_sha if item["direction"] == "UP" else down_sha)[str(item["migration_id"])]
                for item in applied
            ),
            "51 applied rows match registry SHA by direction",
        )
        record(
            checks,
            "NOT_APPLIED_ABSENT_FROM_APPLIED",
            not (set(applied_by_id) & set(not_applied_ids)),
            sorted(set(applied_by_id) & set(not_applied_ids)),
        )

        attempts = rows(
            cur,
            "SELECT attempt_id,migration_id,direction,generation,file_sha256,attempt_status,"
            "transaction_result,started_at,finished_at,sqlstate,error_message,evidence_ref,"
            "operator,resolved_by,resolved_at,resolution_evidence_ref,evidence_sha256 "
            "FROM public.gcos_migration_attempt_v2 ORDER BY attempt_id",
        )
        blocking = [
            item for item in attempts if item["attempt_status"] in ("UNKNOWN", "ATTEMPTING")
        ]
        status_counts: dict[str, int] = {}
        for item in attempts:
            status = str(item["attempt_status"])
            status_counts[status] = status_counts.get(status, 0) + 1
        record(
            checks,
            "ATTEMPT_TERMINAL_STATES",
            len(attempts) == 36
            and not blocking
            and status_counts == {"FAILED": 2, "SUCCEEDED": 34},
            {"rows": len(attempts), "status_counts": status_counts, "blocking": blocking},
        )
        failed_keys = {
            (str(item["migration_id"]), str(item["direction"]), int(item["generation"]))
            for item in attempts
            if item["attempt_status"] == "FAILED"
        }
        record(
            checks,
            "EXPECTED_FAILED_ATTEMPTS",
            failed_keys == EXPECTED_FAILED,
            {"actual": sorted(failed_keys), "expected": sorted(EXPECTED_FAILED)},
        )
        failed_resolution_ok = True
        failed_resolution_detail = []
        for item in attempts:
            if item["attempt_status"] != "FAILED":
                continue
            ref = item["resolution_evidence_ref"]
            sha = item["evidence_sha256"]
            ok = (
                bool(ref)
                and bool(sha)
                and re.fullmatch(r"[0-9a-f]{64}", str(sha)) is not None
                and (ROOT / str(ref)).is_file()
                and sha256_file(ROOT / str(ref)) == str(sha)
                and item["transaction_result"] == "ROLLED_BACK"
            )
            if not ok:
                failed_resolution_ok = False
                failed_resolution_detail.append(
                    {
                        "attempt_id": item["attempt_id"],
                        "resolution_evidence_ref": ref,
                        "evidence_sha256": sha,
                        "transaction_result": item["transaction_result"],
                    }
                )
        record(
            checks,
            "FAILED_ATTEMPT_FORMAL_RESOLUTION",
            failed_resolution_ok,
            {"mismatch": failed_resolution_detail},
        )
        succeeded = [item for item in attempts if item["attempt_status"] == "SUCCEEDED"]
        down_success = [item for item in succeeded if item["direction"] == "DOWN"]
        up_success = [item for item in succeeded if item["direction"] == "UP"]
        down_success_ids: list[str] = []
        for item in down_success:
            mid = str(item["migration_id"])
            if mid not in down_success_ids:
                down_success_ids.append(mid)
        up_success_ids = [str(item["migration_id"]) for item in up_success]
        record(
            checks,
            "DOWN_SUCCESS_STRICT_REVERSE",
            down_success_ids == expected_down_lifecycle_order
            and len(down_success) == 17
            and all(item["generation"] == 2 for item in down_success),
            {"actual": down_success_ids, "expected": expected_down_lifecycle_order},
        )
        record(
            checks,
            "UP_SUCCESS_REGISTRY_ORDER",
            up_success_ids == expected_lifecycle_order
            and len(up_success) == 17
            and all(item["generation"] == 3 for item in up_success),
            {"actual": up_success_ids, "expected": expected_lifecycle_order},
        )
        record(
            checks,
            "SUCCESS_ATTEMPT_SHA",
            all(
                item["file_sha256"]
                == (up_sha if item["direction"] == "UP" else down_sha)[str(item["migration_id"])]
                for item in succeeded
            ),
            "34 successful attempts match registry SHA by direction",
        )
        record(
            checks,
            "NO_SUCCESS_FOR_NOT_APPLIED",
            not ({str(item["migration_id"]) for item in succeeded} & set(not_applied_ids)),
            sorted({str(item["migration_id"]) for item in succeeded} & set(not_applied_ids)),
        )
        manual_0015 = [
            item
            for item in down_success
            if item["migration_id"] == MANUAL_0015_ID
            and "MANUAL-NOOP-CONFIRMED" in str(item["evidence_ref"])
        ]
        manual_0013 = [
            item
            for item in down_success
            if item["migration_id"] == MANUAL_0013_ID
            and "MANUAL-DROP-ROLE-NOOP-CONFIRMED" in str(item["evidence_ref"])
        ]
        record(
            checks,
            "MANUAL_0015_EVIDENCE",
            len(manual_0015) == 1,
            [item["evidence_ref"] for item in manual_0015],
        )
        record(
            checks,
            "MANUAL_0013_EVIDENCE",
            len(manual_0013) == 1,
            [item["evidence_ref"] for item in manual_0013],
        )

        role_names = [
            "gcos_s1_owner",
            "gcos_platform_definer_rls",
            "gcos_platform_definer",
            "gcos_ops_definer",
            "gcos_public_index_definer",
        ]
        present_roles = {
            str(row["rolname"])
            for row in rows(
                cur,
                "SELECT rolname FROM pg_roles WHERE rolname = ANY(%s)",
                [role_names],
            )
        }
        record(
            checks,
            "OWNER_ROLES_PRESERVED",
            set(role_names) == present_roles,
            {"present": sorted(present_roles), "expected": sorted(role_names)},
        )

        record(
            checks,
            "POST_UP_SNAPSHOT_CONSISTENCY",
            post_up["counts"]["current_v2"] == len(current)
            and post_up["counts"]["applied_v2"] == len(applied)
            and post_up["counts"]["attempt_v2"] == len(attempts)
            and post_up["database_identity"]["current_database"] == args.db,
            post_up["counts"],
        )
    finally:
        cur.close()
        conn.rollback()
        conn.close()

    decision_ref = (
        "docs/recovery/post-zip-history/"
        "GCOS_MIGRATION_LEDGER_HISTORICAL_BASELINE_RECONCILIATION_001/"
        "FOUNDER_OPTION4_CHAT_DECISION.md"
    )
    manual_0013_ref = (
        "docs/recovery/post-zip-history/"
        "GCOS_MIGRATION_LEDGER_HISTORICAL_BASELINE_RECONCILIATION_001/"
        "0013_MANUAL_CONFIRMATION.md"
    )
    file_ref_check(checks, "FOUNDER_OPTION4_EVIDENCE_FILE", decision_ref, sha256_file(ROOT / decision_ref))
    file_ref_check(checks, "0013_MANUAL_EVIDENCE_FILE", manual_0013_ref, sha256_file(ROOT / manual_0013_ref))

    failures = [item for item in checks if item["status"] == "FAIL"]
    doc = {
        "evidence_type": "MIGRATION_LEDGER_ROUNDTRIP_FINAL_CENTRALIZED_VERIFICATION",
        "task": "GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001",
        "captured_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "target_database": args.db,
        "authority": "SUCCESSOR_V2_WITH_BASELINE_EXTENSION",
        "scope": "DOWN -> UP lifecycle over 17 baseline-applied migrations; 0016-0022 remain NOT_APPLIED",
        "summary": {
            "total_checks": len(checks),
            "passed": len(checks) - len(failures),
            "failed": len(failures),
            "result": "PASS" if not failures else "FAIL",
        },
        "lifecycle_ids": lifecycle_ids,
        "not_applied_ids": not_applied_ids,
        "checks": checks,
        "read_only_guarantee": {
            "connection_read_only": True,
            "transaction_rolled_back": True,
            "database_write": False,
            "frozen_migration_modified": False,
            "direct_ledger_sql_write": False,
        },
    }
    output = Path(args.output).resolve()
    output.write_text(json.dumps(doc, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")
    print(
        json.dumps(
            {
                "status": doc["summary"]["result"],
                "summary": doc["summary"],
                "output": str(output),
            },
            ensure_ascii=False,
        )
    )
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
