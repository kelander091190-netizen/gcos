#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate Phase 13 evidence index (deliverables + runtime evidence)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "PHASE13-EVIDENCE-INDEX.json"

DELIVERABLES = [
    "PHASE13_FINAL_REPORT.md",
    "MERCHANT_RBAC_SECURITY_COMPLETION_REPORT.md",
    "SETTLEMENT_CENTER_SEVEN_STATE_REPORT.md",
    "PLATFORM_REPORTING_COMPLETION_REPORT.md",
    "W3_DEEP_EDITOR_COMPLETION_REPORT.md",
    "INTERNAL_PERSISTENCE_OUTBOX_GOVERNANCE_REPORT.md",
    "COMMERCE_END_TO_END_ACCEPTANCE_REPORT.md",
    "SECURITY_REGRESSION_REPORT.md",
    "PHASE14_RECOMMENDED_TASK_BOOK.md",
    "PHASE13_GAP_REGISTER.md",
    "PHASE13_MIGRATION_EVIDENCE.md",
    "PHASE13_PG16_EVIDENCE.md",
    "PHASE13_TEST_LOG_SUMMARY.md",
    "PHASE13_API_RUNTIME_EVIDENCE.md",
    "PHASE13_BROWSER_E2E_EVIDENCE.md",
    "PHASE13_SECURITY_SCAN_EVIDENCE.md",
    "PHASE13-PREIMPL-BACKUP.log",
    "PHASE13-FINAL-BACKUP.log",
    "w3/W3_PRODUCT_REQUIREMENTS.md",
    "w3/W3_PRODUCT_INTERACTION_SPEC.md",
    "w3/W3_EDITOR_UX_DESIGN.md",
    "w3/W3_COMPONENT_LIBRARY_SPEC.md",
    "w3/W3_PAGE_SCHEMA_AND_RENDERER_ARCHITECTURE.md",
    "w3/W3_RESPONSIVE_LAYOUT_ENGINE_SPEC.md",
    "w3/W3_TEMPLATE_SYSTEM_SPEC.md",
    "w3/W3_GCOS_COMMERCE_INTEGRATION_SPEC.md",
    "w3/W3_VERSION_PREVIEW_PUBLISH_ARCHITECTURE.md",
    "w3/W3_SECURITY_AND_PERFORMANCE_REPORT.md",
    "w3/W3_VISUAL_ACCEPTANCE_REPORT.md",
    "w3/W3_END_TO_END_ACCEPTANCE_REPORT.md",
    "w3/W3_FINAL_IMPLEMENTATION_REPORT.md",
    "w3/W3_EVIDENCE_INDEX.json",
]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def entry(path: Path) -> dict:
    rel = path.relative_to(ROOT).as_posix()
    return {
        "path": rel,
        "bytes": path.stat().st_size,
        "sha256": sha256(path),
    }


deliverables = []
for name in DELIVERABLES:
    p = ROOT / name
    if p.exists():
        deliverables.append(entry(p))

runtime = [entry(p) for p in sorted(HERE.iterdir()) if p.is_file() and p.name != OUT.name]

summary = {
    "phase": "Phase 13",
    "task_id": "GCOS-PHASE13-CORE-COMMERCIAL-OPERATIONS-COMPLETION-001",
    "w3_task_id": "GCOS-W3-PRODUCT-GRADE-VISUAL-WEBSITE-BUILDER-001",
    "generated_at": "2026-12-07",
    "deliverables": deliverables,
    "runtime_evidence": runtime,
    "counts": {
        "deliverables": len(deliverables),
        "runtime_evidence_files": len(runtime),
        "total_files": len(deliverables) + len(runtime),
    },
    "missing_deliverables": [
        name for name in DELIVERABLES if not (ROOT / name).exists()
    ],
}
OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({
    "path": str(OUT),
    "deliverables": len(deliverables),
    "runtime_evidence_files": len(runtime),
    "total_files": len(deliverables) + len(runtime),
    "missing": summary["missing_deliverables"],
}, ensure_ascii=False))
if summary["missing_deliverables"]:
    raise SystemExit(1)
