#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the Phase 17 evidence index and archive manifest with SHA-256."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
PHASE = HERE.parent
ROOT = PHASE.parents[2]
PLACEHOLDER = re.compile(r"(<<[A-Z_]+>>|\bTODO\b|\bTBD\b|PLACEHOLDER)", re.I)

files = sorted(
    p for p in PHASE.rglob("*")
    if p.is_file() and p.name != "P17_EVIDENCE_INDEX.md" and p.name != "P17_ARCHIVE_MANIFEST.json"
)
rows = []
placeholder_hits = []
for p in files:
    data = p.read_bytes()
    rel = p.relative_to(ROOT).as_posix()
    row = {
        "path": rel,
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }
    rows.append(row)
    if (
        p.suffix.lower() in {".md", ".json", ".ts", ".tsx", ".py", ".mjs", ".log"}
        and not p.name.startswith("P17_BUILD_EVIDENCE_INDEX")
    ):
        try:
            text = data.decode("utf-8", errors="ignore")
            if PLACEHOLDER.search(text):
                placeholder_hits.append(rel)
        except Exception:
            pass

FORMAL_NAMES = {
    "P17_FINAL_REPORT.md",
    "P17_P0_ACCOUNT_SECURITY_REPORT.md",
    "P17_P1_SECURITY_REPORT.md",
    "P17_BROWSER_E2E_REPORT.md",
    "P17_W3_RESPONSIVE_A11Y_REPORT.md",
    "P17_SECURITY_AND_REGRESSION_REPORT.md",
    "P17_REQUIREMENT_TRACEABILITY_MATRIX.md",
    "P17_REQUIREMENT_TRACEABILITY_MATRIX.json",
    "P17_PRD_STATUS_DIFF.md",
    "P17_PRD_STATUS_DIFF.json",
    "P17_RISK_GAP_REGISTER.md",
    "P17_BACKUP_RESTORE_REPORT.md",
}
formal = [r for r in rows if Path(r["path"]).name in FORMAL_NAMES]
manifest = {
    "phase": "GCOS-PHASE17-SECURITY-REMEDIATION-AND-CORE-E2E-CLOSURE-001",
    "generated_files": len(rows),
    "formal_deliverables": len(formal),
    "placeholder_hits": placeholder_hits,
    "files": rows,
}
(PHASE / "P17_ARCHIVE_MANIFEST.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

md = [
    "# P17 完整证据索引及归档清单",
    "",
    f"- 归档目录：`docs/internal-readiness/phase17/`",
    f"- 文件总数：**{len(rows)}**；正式交付物文件：**{len(formal)}**（第 11 项为本索引自身，不进入自身清单）",
    f"- 占位符扫描：**{len(placeholder_hits)} hit**",
    "- 所有 SHA-256 见 `P17_ARCHIVE_MANIFEST.json`；此索引为只读生成，不修改源证据。",
    "",
    "## 正式交付物",
    "",
]
for r in formal:
    md.append(f"- `{r['path']}` · `{r['sha256'][:16]}…` · {r['bytes']} B")
md.extend(["", "## 证据与运行记录（节选）", ""])
for r in rows:
    if r in formal:
        continue
    md.append(f"- `{r['path']}` · `{r['sha256'][:16]}…`")
(PHASE / "P17_EVIDENCE_INDEX.md").write_text("\n".join(md) + "\n", encoding="utf-8")
print(json.dumps({"files": len(rows), "formal": len(formal), "placeholder_hits": len(placeholder_hits)}, ensure_ascii=False))
