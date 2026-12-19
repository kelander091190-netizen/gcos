#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the Phase 11 evidence index with SHA-256 for every deliverable."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
PHASE11 = HERE.parent
ROOT = PHASE11.parents[2]
OUT = PHASE11 / "PHASE11-EVIDENCE-INDEX.json"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rel(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


docs = sorted(
    [p for p in PHASE11.iterdir() if p.is_file() and p.name != OUT.name],
    key=lambda p: p.name,
)
ui = sorted(
    [ROOT / "docs/ui-ux/phase11/GCOS_UI_UX_REDESIGN_BLUEPRINT.md"],
    key=lambda p: p.name,
)
runtime = sorted([p for p in HERE.iterdir() if p.is_file()], key=lambda p: p.name)

index = {
    "task": "GCOS-PHASE11-AIRWALLEX-FIRST-COMMERCIAL-READINESS-001",
    "generated_at_source": "workspace files at Phase 11 final acceptance",
    "final_status": {
        "AIRWALLEX_INTEGRATION": "PASS_WITH_GAPS",
        "PROVIDER_ABSTRACTION": "PASS_WITH_GAPS",
        "FUNDS_AND_PAYOUT_DESIGN": "PASS_WITH_GAPS",
        "INTERNAL_RELIABILITY": "PASS_WITH_GAPS",
        "SOURCE_ARCHITECTURE_AUDIT": "PASS_WITH_GAPS",
        "UI_UX_DESIGN_READINESS": "PASS_WITH_GAPS",
        "COMMERCIAL_RELEASE": "NOT_READY",
    },
    "deliverables": [
        {"path": rel(p), "bytes": p.stat().st_size, "sha256": sha256(p)} for p in docs + ui
    ],
    "runtime_evidence": [
        {"path": rel(p), "bytes": p.stat().st_size, "sha256": sha256(p)} for p in runtime
    ],
    "counts": {
        "deliverables": len(docs) + len(ui),
        "runtime_evidence_files": len(runtime),
        "total_files": len(docs) + len(ui) + len(runtime),
    },
}

OUT.write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"path": rel(OUT), **index["counts"]}, ensure_ascii=False))
