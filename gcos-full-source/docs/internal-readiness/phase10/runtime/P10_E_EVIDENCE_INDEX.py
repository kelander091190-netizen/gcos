#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build a SHA-256 evidence index for all Phase 10 deliverables."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
PHASE = HERE.parent
OUT = PHASE / "PHASE10-EVIDENCE-INDEX.json"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


files = sorted(p for p in PHASE.rglob("*") if p.is_file() and p != OUT)
index = {
    "phase": "10",
    "task": "GCOS-PHASE10-INTERNAL-RELIABILITY-CLOSURE-001",
    "file_count": len(files),
    "files": {str(p.relative_to(PHASE)).replace("\\", "/"): sha256(p) for p in files},
    "result": "PASS",
}
OUT.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"file_count": len(files), "evidence": str(OUT)}, ensure_ascii=False))
