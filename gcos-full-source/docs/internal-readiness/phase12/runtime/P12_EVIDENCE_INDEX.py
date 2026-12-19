#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate Phase 12 evidence index (deliverables + runtime evidence)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / "PHASE12-EVIDENCE-INDEX.json"

DELIVERABLES = [
    "PHASE12_FINAL_REPORT.md",
    "GCOS_PLATFORM_COMPLETENESS_AUDIT.md",
    "WEBSITE_BUYER_PLATFORM_COMPLETION_REPORT.md",
    "MERCHANT_PLATFORM_COMPLETION_REPORT.md",
    "PLATFORM_ADMIN_COMPLETION_REPORT.md",
    "WEBSITE_BUILDER_COMPLETION_REPORT.md",
    "COMMERCE_LIFECYCLE_ACCEPTANCE_REPORT.md",
    "INTERNAL_RELIABILITY_REPORT.md",
    "SECURITY_AND_REGRESSION_REPORT.md",
    "UI_UX_IMPLEMENTATION_REPORT.md",
    "PHASE13_RECOMMENDED_TASK_BOOK.md",
    "PHASE12-PREIMPL-BACKUP.log",
    "PHASE12-FINAL-BACKUP.log",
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
    "phase": "Phase 12",
    "task_id": "GCOS-PHASE12-CORE-PLATFORM-COMPLETION-001",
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
