#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the evidence payload consumed by the successor V2 baseline restore."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

STATE_MAP = {
    "VERIFIED_APPLIED": "APPLIED",
    "SUPERSEDED_BY_0010": "SUPERSEDED",
    "NOT_APPLIED": "NOT_APPLIED",
    "NOT_VERIFIED": "NOT_VERIFIED",
}


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def relative(path: Path) -> str:
    return str(path.relative_to(ROOT)).replace("\\", "/")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--structure-json", required=True)
    parser.add_argument("--decision", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    structure_path = Path(args.structure_json).resolve()
    decision_path = Path(args.decision).resolve()
    output = Path(args.output).resolve()
    structure = json.loads(structure_path.read_text(encoding="utf-8"))
    if structure.get("evidence_type") != "MIGRATION_0001_0022_STRUCTURE_RECONCILIATION":
        raise SystemExit("STRUCTURE_EVIDENCE_TYPE_MISMATCH")
    if structure.get("target_database") != "gcos_mvp05_rt_down_test":
        raise SystemExit("STRUCTURE_TARGET_DATABASE_MISMATCH")

    results = structure["results"]
    if len(results) != 24 or len({r["migration_id"] for r in results}) != 24:
        raise SystemExit("STRUCTURE_RESULT_COUNT_INVALID")
    if any(not r["legacy_evidence_consistent"] or not r["file_sha_consistent"] for r in results):
        raise SystemExit("STRUCTURE_EVIDENCE_INCONSISTENT")

    evidence_sha = sha256_file(structure_path)
    decision_sha = sha256_file(decision_path)
    evidence_ref = relative(structure_path)
    captured_at = dt.datetime.now().astimezone().isoformat(timespec="seconds")

    states = []
    for row in results:
        source_status = row["structure_status"]
        state = STATE_MAP.get(source_status)
        if state is None:
            raise SystemExit(f"UNMAPPED_STRUCTURE_STATUS:{source_status}")
        legacy = row.get("legacy") or {}
        note = None
        if source_status == "SUPERSEDED_BY_0010":
            note = row.get("supersession_evidence")
        elif state == "NOT_APPLIED":
            note = "Live structure markers absent; legacy COMMITTED row is not structural proof."
        states.append(
            {
                "migration_id": row["migration_id"],
                "state": state,
                "generation": 1,
                "evidence_ref": evidence_ref,
                "evidence_sha256": evidence_sha,
                "applied_at": legacy.get("applied_at"),
                "verified_at": captured_at,
                "notes": note,
            }
        )

    counts: dict[str, int] = {}
    for item in states:
        counts[item["state"]] = counts.get(item["state"], 0) + 1
    if counts != {"APPLIED": 16, "SUPERSEDED": 1, "NOT_APPLIED": 7}:
        raise SystemExit(f"BASELINE_STATE_COUNT_INVALID:{counts}")

    payload = {
        "task": "GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001",
        "target_database": "gcos_mvp05_rt_down_test",
        "generated_at": captured_at,
        "authority": "SUCCESSOR_V2_PLUS_LIVE_STRUCTURE_EVIDENCE",
        "source_evidence": {
            "structure_json": evidence_ref,
            "structure_json_sha256": evidence_sha,
            "founder_decision": relative(decision_path),
            "founder_decision_sha256": decision_sha,
            "legacy_committed_is_structural_proof": False,
        },
        "state_counts": counts,
        "states": states,
    }
    output.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(
        json.dumps(
            {
                "status": "BASELINE_PAYLOAD_PASS",
                "output": str(output),
                "state_counts": counts,
                "payload_sha256": sha256_file(output),
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
