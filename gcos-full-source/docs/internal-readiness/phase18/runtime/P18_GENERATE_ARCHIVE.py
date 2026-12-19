#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate P18 evidence index and archive manifest with SHA-256 anchors."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
PHASE = ROOT / "docs/internal-readiness/phase18"
FORMAL = [
    "docs/internal-readiness/phase18/P18_FINAL_REPORT.md",
    "docs/internal-readiness/phase18/evidence/P18_STEP_UP_SECURITY_REPORT.md",
    "docs/internal-readiness/phase18/evidence/P18_W3_ADVANCED_EDITING_A11Y_REPORT.md",
    "docs/internal-readiness/phase18/P18_W3_12_VISUAL_REPORT.md",
    "docs/internal-readiness/phase18/evidence/P18_SECURITY_AND_REGRESSION_REPORT.md",
    "docs/internal-readiness/phase18/P18_REQUIREMENT_TRACEABILITY_MATRIX.md",
    "docs/internal-readiness/phase18/P18_REQUIREMENT_TRACEABILITY_MATRIX.json",
    "docs/internal-readiness/phase18/P18_PRD_STATUS_DIFF.md",
    "docs/internal-readiness/phase18/P18_PRD_STATUS_DIFF.json",
    "docs/internal-readiness/phase18/evidence/P18_RISK_GAP_REGISTER.md",
    "docs/internal-readiness/phase18/evidence/P18_BACKUP_RESTORE_REPORT.md",
    "docs/internal-readiness/phase18/P18_EVIDENCE_INDEX.md",
]
PLACEHOLDER = re.compile(r"\b(TODO|TBD|FIXME|PLACEHOLDER)\b|待补充|<占位>")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def collect() -> dict[str, dict]:
    out = {}
    for p in sorted(PHASE.rglob("*")):
        if p.is_file() and p.name != "P18_ARCHIVE_MANIFEST.json":
            rel = p.relative_to(ROOT).as_posix()
            out[rel] = {"path": rel, "bytes": p.stat().st_size, "sha256": sha256(p)}
    return out


def placeholder_hits() -> list[str]:
    hits = []
    for rel in FORMAL:
        p = ROOT / rel
        if not p.exists():
            continue
        for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            if PLACEHOLDER.search(line):
                hits.append(f"{rel}:{n}")
    return hits


files = collect()
hits = placeholder_hits()
manifest = {
    "phase": "GCOS-PHASE18-STEP-UP-AND-W3-ADVANCED-EDITING-001",
    "generated_files": len(files),
    "formal_deliverables": len(FORMAL),
    "placeholder_hits": hits,
    "files": [files[k] for k in sorted(files)],
}
(PHASE / "P18_ARCHIVE_MANIFEST.json").write_text(
    json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)

lines = [
    "# P18 完整证据索引及归档清单",
    "",
    "- 归档目录：`docs/internal-readiness/phase18/`",
    f"- 文件总数：**{len(files)}**；正式交付物文件：**{len(FORMAL)}**",
    f"- 占位符扫描：**{len(hits)} hit**",
    "- 所有 SHA-256 见 `P18_ARCHIVE_MANIFEST.json`；此索引为只读生成，不修改源证据。",
    "",
    "## 正式交付物",
    "",
]
for rel in FORMAL:
    if rel in files:
        lines.append(
            f"- `{rel}` · `{files[rel]['sha256'][:16]}…` · {files[rel]['bytes']} B"
        )
lines += ["", "## 证据与运行记录", ""]
for rel in sorted(files):
    if rel not in FORMAL and not rel.endswith("P18_ARCHIVE_MANIFEST.json"):
        lines.append(f"- `{rel}` · `{files[rel]['sha256'][:16]}…`")
(PHASE / "P18_EVIDENCE_INDEX.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

# Refresh manifest so the index file itself is anchored.
files = collect()
manifest["generated_files"] = len(files)
manifest["files"] = [files[k] for k in sorted(files)]
(PHASE / "P18_ARCHIVE_MANIFEST.json").write_text(
    json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
print(json.dumps({"files": len(files), "formal": len(FORMAL), "placeholder_hits": len(hits)}, ensure_ascii=False))
