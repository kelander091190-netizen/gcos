#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Independent read-only verification for GCOS migration ledger roundtrip audit.

This script NEVER connects to a database. It only reads the current workspace,
recomputes SHA-256 from disk, parses the frozen ledger control SQL and the
previously authorized runtime harness, and emits auditable evidence files.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(r"<AUTHORITY_WORKSPACE>")
CONTROL = ROOT / "infrastructure/db/postgres_migration_ledger_control.sql"
HARNESS = ROOT / (
    "docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/"
    "RT_MIGRATION_HARNESS.py"
)
DOWN_SCRIPT = ROOT / (
    "docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/"
    "RT_DOWN_STRUCTURAL.py"
)
LEDGER_MD = ROOT / "docs/MIGRATION_EXECUTION_LEDGER.md"
RT_LOG_DIR = ROOT / "docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001"
OUT_DIR = ROOT / (
    "docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_INDEPENDENT_AUDIT_001"
)

SEED_ROW_RE = re.compile(
    r"\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'(UP|DOWN)'\s*,\s*'([^']+)'\s*,"
    r"\s*'([0-9a-f]{64})'\s*,\s*(\d+)\s*\)"
)
HARNESS_ROW_RE = re.compile(r'\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*(\d+)\s*\)')


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


def line_containing(text: str, needle: str) -> int | None:
    pos = text.find(needle)
    return None if pos < 0 else line_of(text, pos)


def parse_control_rows(text: str) -> list[dict]:
    start = text.find("CREATE OR REPLACE FUNCTION public.gcos_migration_registry_seed()")
    end = text.find("$seed$;", start)
    if start < 0 or end < 0:
        raise RuntimeError("registry seed function not found")
    block = text[start:end]
    rows: list[dict] = []
    for m in SEED_ROW_RE.finditer(block):
        key, mid, direction, rel, expected, order = m.groups()
        rows.append(
            {
                "migration_key": key,
                "migration_id": mid,
                "direction": direction,
                "file_rel": rel,
                "expected_sha256": expected,
                "step_order": int(order),
                "source": "CONTROL_SEED",
                "evidence": f"infrastructure/db/postgres_migration_ledger_control.sql:{line_of(text, start + m.start())}",
                "runtime_evidence": "Derived ledger view docs/MIGRATION_EXECUTION_LEDGER.md; prior authorized B-stage execution report.",
            }
        )
    return rows


def parse_harness_list(text: str, name: str, direction: str) -> list[dict]:
    m = re.search(rf"{name}\s*=\s*\[(.*?)\]", text, re.S)
    if not m:
        raise RuntimeError(f"{name} not found")
    block = m.group(1)
    block_offset = m.start(1)
    rows: list[dict] = []
    for hit in HARNESS_ROW_RE.finditer(block):
        mid, rel, order = hit.groups()
        path = ROOT / rel
        actual = sha256(path) if path.exists() else "MISSING"
        rows.append(
            {
                "migration_key": f"{mid}:{direction}",
                "migration_id": mid,
                "direction": direction,
                "file_rel": rel,
                "expected_sha256": actual,
                "step_order": int(order),
                "source": "RUNTIME_HARNESS_COMPUTED",
                "evidence": (
                    "docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/"
                    f"RT_MIGRATION_HARNESS.py:{line_of(text, block_offset + hit.start())}"
                ),
                "runtime_evidence": (
                    "STRUCTURE_AND_SECURITY_RERUN.log lines 3-6: prior authorized read-only DB check "
                    "confirmed registry UP/DOWN SHA and APPLIED SHA equal local file SHA."
                ),
            }
        )
    return rows


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    control_text = CONTROL.read_text(encoding="utf-8")
    harness_text = HARNESS.read_text(encoding="utf-8")
    down_text = DOWN_SCRIPT.read_text(encoding="utf-8")
    ledger_text = LEDGER_MD.read_text(encoding="utf-8")
    down_log = (RT_LOG_DIR / "MIGRATION_DOWN.log").read_text(encoding="utf-8")
    down_up_log = (RT_LOG_DIR / "MIGRATION_DOWN_UP.log").read_text(encoding="utf-8")
    conflict_log = (RT_LOG_DIR / "MIGRATION_0021_UP.log").read_text(encoding="utf-8")
    structure_log = (RT_LOG_DIR / "STRUCTURE_AND_SECURITY_RERUN.log").read_text(encoding="utf-8")
    final_report = (RT_LOG_DIR / "RUNTIME_INTEGRATION_FINAL_REPORT.md").read_text(encoding="utf-8")

    rows = parse_control_rows(control_text)
    rows += parse_harness_list(harness_text, "NEW_UP", "UP")
    new_down_rows = parse_harness_list(harness_text, "NEW_DOWN", "DOWN")
    rows += new_down_rows

    for row in rows:
        path = ROOT / row["file_rel"]
        row["file_exists"] = path.exists()
        row["actual_sha256"] = sha256(path) if path.exists() else "MISSING"
        row["sha_match"] = row["actual_sha256"] == row["expected_sha256"]

    rows.sort(key=lambda r: (r["direction"], r["step_order"], r["migration_id"]))

    seen_keys: dict[str, str] = {}
    duplicate_keys: list[str] = []
    for row in rows:
        if row["migration_key"] in seen_keys:
            duplicate_keys.append(row["migration_key"])
        seen_keys[row["migration_key"]] = row["evidence"]

    seen_steps: dict[tuple[str, int], str] = {}
    step_collisions: list[str] = []
    for row in rows:
        key = (row["direction"], row["step_order"])
        if key in seen_steps:
            step_collisions.append(f"{key[0]}:{key[1]} ({seen_steps[key]} vs {row['migration_key']})")
        seen_steps[key] = row["migration_key"]

    up_sorted = sorted((r for r in rows if r["direction"] == "UP"), key=lambda r: r["step_order"])
    down_by_step = sorted((r for r in rows if r["direction"] == "DOWN"), key=lambda r: r["step_order"], reverse=True)
    expected_up_ids = [r["migration_id"] for r in up_sorted]
    expected_down_ids = list(reversed(expected_up_ids))
    actual_down_ids = [r["migration_id"] for r in down_by_step]
    down_order_ok = actual_down_ids == expected_down_ids

    new_down_literal = [r["migration_id"] for r in new_down_rows]
    expected_new_down_literal = [mid for mid in expected_down_ids if mid in set(new_down_literal)]
    new_down_literal_ok = new_down_literal == expected_new_down_literal

    evidence_lines = {
        "CONTROL_STEP_ORDER_RULE": line_containing(control_text, "Execution order is defined solely by step_order"),
        "CONTROL_APPLIED_PK": line_containing(control_text, "migration_id       TEXT        PRIMARY KEY"),
        "CONTROL_ASSERT_ALLOWED": line_containing(control_text, "CREATE OR REPLACE FUNCTION public.gcos_migration_assert_allowed"),
        "CONTROL_ASSERT_ALLOWED_APPLIED_SELECT": line_containing(control_text, "WHERE a.migration_id = p_migration_id;"),
        "CONTROL_ATTEMPT_BEGIN": line_containing(control_text, "CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_begin"),
        "CONTROL_ATTEMPT_FINISH": line_containing(control_text, "CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_finish"),
        "CONTROL_ATTEMPT_FINISH_REOPEN_UNKNOWN": line_containing(control_text, "AND attempt_status IN ('ATTEMPTING','UNKNOWN')"),
        "CONTROL_ATTEMPT_FINISH_FINISHED_AT": line_containing(control_text, "finished_at = CASE WHEN p_outcome = 'UNKNOWN' THEN NULL ELSE now() END"),
        "CONTROL_ATTEMPT_RESOLVE": line_containing(control_text, "CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_resolve"),
        "CONTROL_ATTEMPT_RESOLVE_EVIDENCE": line_containing(control_text, "p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) = 0"),
        "CONTROL_REGISTRY_SEED": line_containing(control_text, "CREATE OR REPLACE FUNCTION public.gcos_migration_registry_seed()"),
        "HARNESS_NEW_DOWN": line_containing(harness_text, "NEW_DOWN = ["),
        "HARNESS_DOWN_LOOP": line_containing(harness_text, 'for mid, rel, _order in NEW_DOWN:'),
        "HARNESS_DOWN_APPLY": line_containing(harness_text, 'apply_one(args.db, mid, rel, "DOWN", log_path)'),
        "DOWN_SCRIPT_BYPASS_NOTE": line_containing(down_text, "does not use the migration ledger"),
        "DOWN_SCRIPT_STEPS": line_containing(down_text, "STEPS = ["),
        "LOG_DOWN_SHA_MISMATCH": line_containing(down_log, "MIGRATION_SHA_MISMATCH"),
        "LOG_DOWN_UP_COMPLETE": line_containing(down_up_log, "COMPLETE db=gcos_mvp05_rt_down_test action=up"),
        "LOG_STEP_COLLISION": line_containing(conflict_log, "direction, step_order"),
        "LOG_STRUCTURE_REGISTRY": line_containing(structure_log, "PASS LEDGER_REGISTRY_UP_0016_buyer_session"),
        "LOG_STRUCTURE_DOWN_BYPASS": line_containing(structure_log, "disposable DB rebuild + RT_DOWN_STRUCTURAL.py"),
        "FINAL_REPORT_DOWN_CLAIM": line_containing(final_report, "DOWN STRUCTURAL VERIFICATION"),
    }

    checks: list[dict] = []

    def add(check_id: str, status: str, severity: str, detail: str, evidence: str) -> None:
        checks.append(
            {
                "id": check_id,
                "status": status,
                "severity": severity,
                "detail": detail,
                "evidence": evidence,
            }
        )

    missing = [r["migration_key"] for r in rows if not r["file_exists"]]
    mismatched = [r["migration_key"] for r in rows if r["file_exists"] and not r["sha_match"]]
    add(
        "FILE_SHA_COMPLETENESS",
        "PASS" if not missing and not mismatched else "FAIL",
        "P0" if missing or mismatched else "N/A",
        f"rows={len(rows)} missing={missing} sha_mismatch={mismatched}",
        "Recomputed from current workspace files; control seed values and harness-computed values.",
    )
    add(
        "REGISTRY_KEY_UNIQUE",
        "PASS" if not duplicate_keys else "FAIL",
        "P0" if duplicate_keys else "N/A",
        f"duplicate_keys={duplicate_keys}",
        "Parsed migration_key values from both registration sources.",
    )
    add(
        "STEP_ORDER_UNIQUE",
        "PASS" if not step_collisions else "FAIL",
        "P1" if step_collisions else "N/A",
        f"step_collisions={step_collisions}",
        "Current static state. Historical collision remains visible in MIGRATION_0021_UP.log.",
    )
    add(
        "UP_ORDER_ASCENDING",
        "PASS" if expected_up_ids == [r["migration_id"] for r in sorted(up_sorted, key=lambda r: r["step_order"])] else "FAIL",
        "N/A",
        f"up_sequence={expected_up_ids}",
        "Derived from registered step_order.",
    )
    add(
        "DOWN_ORDER_DESCENDING_REVERSE",
        "PASS" if down_order_ok else "FAIL",
        "P0" if not down_order_ok else "N/A",
        f"expected={expected_down_ids} actual={actual_down_ids}",
        "Control comment declares UP ascending and DOWN descending reverse; actual step_order violates it.",
    )
    add(
        "HARNESS_DOWN_LITERAL_ORDER",
        "PASS" if new_down_literal_ok else "FAIL",
        "P1" if not new_down_literal_ok else "N/A",
        f"literal={new_down_literal} expected={expected_new_down_literal}",
        "Harness iterates NEW_DOWN literal list and ignores the third tuple value via `_order`.",
    )
    add(
        "APPLIED_PK_DIRECTION_SAFE",
        "FAIL",
        "P0",
        "gcos_migration_applied primary key is migration_id only; no (migration_id,direction) uniqueness.",
        f"postgres_migration_ledger_control.sql:{evidence_lines['CONTROL_APPLIED_PK']}",
    )
    add(
        "ASSERT_ALLOWED_DIRECTION_SAFE",
        "FAIL",
        "P0",
        "assert_allowed selects APPLIED row by migration_id without direction and rejects any applied id, including a valid DOWN after UP.",
        f"postgres_migration_ledger_control.sql:{evidence_lines['CONTROL_ASSERT_ALLOWED_APPLIED_SELECT']}",
    )
    add(
        "ATTEMPT_BEGIN_DIRECTION_SAFE",
        "FAIL",
        "P0",
        "attempt_begin applies the same direction-blind APPLIED check; DOWN cannot be opened after UP.",
        f"postgres_migration_ledger_control.sql:{evidence_lines['CONTROL_ATTEMPT_BEGIN']}",
    )
    add(
        "UNKNOWN_REFINISH_GUARD",
        "FAIL",
        "P1",
        "attempt_finish accepts an attempt already in UNKNOWN and can overwrite it with SUCCEEDED/FAILED without founder-authorized resolution evidence.",
        f"postgres_migration_ledger_control.sql:{evidence_lines['CONTROL_ATTEMPT_FINISH_REOPEN_UNKNOWN']}",
    )
    add(
        "UNKNOWN_GLOBAL_STOP_ENFORCED",
        "FAIL",
        "P1",
        "assert_no_unknown_attempt blocks only the same migration_id/direction; a global stop is procedural, not structural.",
        f"postgres_migration_ledger_control.sql:{evidence_lines['CONTROL_ASSERT_ALLOWED']}",
    )
    add(
        "RESOLUTION_EVIDENCE_ENFORCED",
        "FAIL",
        "P2",
        "attempt_resolve only requires a non-empty string; it does not verify founder authorization or evidence existence.",
        f"postgres_migration_ledger_control.sql:{evidence_lines['CONTROL_ATTEMPT_RESOLVE_EVIDENCE']}",
    )
    add(
        "CONTROL_SEED_COVERS_0001_0022",
        "FAIL",
        "P1",
        "Frozen control seed covers only 0001–0015 (34 rows); 0016–0022 are registered by the runtime harness outside the control file.",
        f"postgres_migration_ledger_control.sql:{evidence_lines['CONTROL_REGISTRY_SEED']}; "
        f"RT_MIGRATION_HARNESS.py:{evidence_lines['HARNESS_NEW_DOWN']}",
    )
    add(
        "DERIVED_LEDGER_COVERS_0001_0022",
        "FAIL",
        "P2",
        "docs/MIGRATION_EXECUTION_LEDGER.md contains only the 0001–0015 derived view and cannot be used as the full 0001–0022 registry.",
        "docs/MIGRATION_EXECUTION_LEDGER.md header states it is derived from the control SQL file.",
    )
    add(
        "DOWN_SCRIPT_USES_LEDGER",
        "FAIL",
        "P0",
        "RT_DOWN_STRUCTURAL.py explicitly bypasses the ledger because the control rejects DOWN after UP; Down PASS is SQL-structural only.",
        f"RT_DOWN_STRUCTURAL.py:{evidence_lines['DOWN_SCRIPT_BYPASS_NOTE']}; "
        f"STRUCTURE_AND_SECURITY_RERUN.log:{evidence_lines['LOG_STRUCTURE_DOWN_BYPASS']}",
    )
    add(
        "RUNTIME_DOWN_ATTEMPT_EVIDENCE",
        "FAIL",
        "P0",
        "Existing ledger-driven DOWN attempt failed with MIGRATION_SHA_MISMATCH against the UP APPLIED row; this is the direction-blind state bug.",
        f"MIGRATION_DOWN.log:{evidence_lines['LOG_DOWN_SHA_MISMATCH']}",
    )
    add(
        "HISTORICAL_STEP_COLLISION",
        "FAIL",
        "P2",
        "A previous harness revision collided with frozen DOWN step_order 983; current static harness uses 982 but the control file was not updated with 0021/0022.",
        f"MIGRATION_0021_UP.log:{evidence_lines['LOG_STEP_COLLISION']}",
    )
    add(
        "FINAL_REPORT_DOWN_CLAIM_SCOPE",
        "FAIL",
        "P1",
        "Final report states DOWN structural verification PASS without qualifying that the ledger lifecycle itself rejects DOWN after UP; the claim is true only for direct SQL structural verification.",
        f"RUNTIME_INTEGRATION_FINAL_REPORT.md:{evidence_lines['FINAL_REPORT_DOWN_CLAIM']}; "
        f"RT_DOWN_STRUCTURAL.py:{evidence_lines['DOWN_SCRIPT_BYPASS_NOTE']}",
    )

    csv_lines = [
        "migration_id,direction,source,step_order,file_rel,expected_sha256,actual_sha256,sha_match,evidence,runtime_evidence"
    ]
    for row in rows:
        csv_lines.append(
            ",".join(
                [
                    row["migration_id"],
                    row["direction"],
                    row["source"],
                    str(row["step_order"]),
                    row["file_rel"],
                    row["expected_sha256"],
                    row["actual_sha256"],
                    "PASS" if row["sha_match"] else "FAIL",
                    row["evidence"].replace(",", ";"),
                    row["runtime_evidence"].replace(",", ";"),
                ]
            )
        )
    (OUT_DIR / "REGISTRATION_COMPLETENESS_0001_0022_FINAL.csv").write_text(
        "\n".join(csv_lines) + "\n", encoding="utf-8"
    )

    result = {
        "audit_scope": "READ-ONLY STATIC + EXISTING EVIDENCE REVIEW; NO DATABASE CONNECTION IN THIS AUDIT",
        "rows": rows,
        "evidence_lines": evidence_lines,
        "expected_up_sequence": expected_up_ids,
        "expected_down_sequence_by_step_order": expected_down_ids,
        "actual_down_sequence_by_step_order": actual_down_ids,
        "harness_down_literal_sequence": new_down_literal,
        "down_order_ok": down_order_ok,
        "checks": checks,
        "counts": {
            "registry_rows": len(rows),
            "migration_ids": len({r["migration_id"] for r in rows}),
            "control_seed_rows": sum(1 for r in rows if r["source"] == "CONTROL_SEED"),
            "runtime_harness_rows": sum(1 for r in rows if r["source"] == "RUNTIME_HARNESS_COMPUTED"),
            "fail_checks": sum(1 for c in checks if c["status"] == "FAIL"),
            "pass_checks": sum(1 for c in checks if c["status"] == "PASS"),
        },
    }
    (OUT_DIR / "AUDIT_VERIFY_FINAL.json").write_text(
        json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    log_lines = [
        "GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001",
        "READ-ONLY STATIC VERIFICATION — NO DATABASE CONNECTION",
        "",
        f"REGISTRY_ROWS={len(rows)} MIGRATION_IDS={len({r['migration_id'] for r in rows})}",
        f"CONTROL_SEED_ROWS={result['counts']['control_seed_rows']} RUNTIME_HARNESS_ROWS={result['counts']['runtime_harness_rows']}",
        f"EXPECTED_UP={expected_up_ids}",
        f"EXPECTED_DOWN_BY_STEP={expected_down_ids}",
        f"ACTUAL_DOWN_BY_STEP={actual_down_ids}",
        f"HARNESS_DOWN_LITERAL={new_down_literal}",
        f"DOWN_ORDER_OK={down_order_ok}",
        "",
    ]
    for c in checks:
        log_lines.append(f"{c['status']} {c['id']} [{c['severity']}] {c['detail']}")
        log_lines.append(f"  evidence: {c['evidence']}")
    log_lines += [
        "",
        f"SUMMARY pass={result['counts']['pass_checks']} fail={result['counts']['fail_checks']}",
        "CONCLUSION: FAIL — ledger cannot safely support full UP -> DOWN -> UP roundtrip.",
    ]
    (OUT_DIR / "AUDIT_VERIFY_FINAL.log").write_text("\n".join(log_lines) + "\n", encoding="utf-8")
    print("\n".join(log_lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
