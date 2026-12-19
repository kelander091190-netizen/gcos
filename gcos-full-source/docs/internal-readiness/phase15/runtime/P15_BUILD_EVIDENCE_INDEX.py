#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the Phase 15 evidence index without reading local credential files."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
OUT = BASE / "PHASE15_EVIDENCE_INDEX.json"

DOCS = [
    "PHASE15_FINAL_REPORT.md",
    "PHASE15_AUTHENTICATED_BROWSER_ACCEPTANCE_REPORT.md",
    "PHASE15_W3_12_BASELINE_VISUAL_REPORT.md",
    "PHASE15_W3_PRODUCT_COMPLETION_REPORT.md",
    "PHASE15_V2_MIGRATION_CONTROL_RECONCILIATION_REPORT.md",
    "PHASE15_PERSISTENCE_MODE_TRANSITION_VALIDATION_REPORT.md",
    "PHASE15_SECURITY_REGRESSION_REPORT.md",
    "PHASE15_TEST_GATE_REPORT.md",
    "PHASE15_GAP_REGISTER.md",
]

RUNTIME = [
    "runtime/P15_PREIMPL_STATE.json",
    "runtime/P15_PREIMPL_BACKUP.log",
    "runtime/P15_AUTH_BROWSER.evidence.json",
    "runtime/P15_W3_SEED.evidence.json",
    "runtime/P15_W3_VISUAL_12.evidence.json",
    "runtime/P15_W3_HUMAN_REVIEW.json",
    "runtime/P15_V2_DIFF_MATRIX.evidence.json",
    "runtime/P15_PERSISTENCE_TRANSITION.evidence.json",
    "runtime/P15_GATE_UNIT.log",
    "runtime/P15_GATE_FINAL.log",
    "runtime/P15_FINAL_BACKUP.log",
]

EXCLUDED = [
    "runtime/P15_TEST_CREDENTIALS.local.json (local fictional credentials)",
    "node_modules",
    "dist",
    ".git",
]


def main() -> None:
    screenshots = sorted(
        str(p.relative_to(BASE)).replace("\\", "/")
        for p in (BASE / "runtime/w3-12-baseline").glob("*.png")
    )
    paths = DOCS + RUNTIME + screenshots
    entries = []
    for rel in paths:
        path = BASE / rel
        raw = path.read_bytes()
        entries.append(
            {
                "path": f"docs/internal-readiness/phase15/{rel}",
                "bytes": len(raw),
                "sha256": hashlib.sha256(raw).hexdigest(),
            }
        )

    out = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "task_id": "GCOS-PHASE15-PRODUCT-COMPLETENESS-AND-USER-ACCEPTANCE-001",
        "status": "PASS_WITH_GAPS",
        "commercial_release": "NOT_READY",
        "deliverable_count": len(DOCS) + 1,
        "evidence_entry_count": len(entries),
        "excluded": EXCLUDED,
        "entries": entries,
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        json.dumps(
            {
                "deliverables": out["deliverable_count"],
                "evidence_entries": out["evidence_entry_count"],
                "output": str(OUT),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
