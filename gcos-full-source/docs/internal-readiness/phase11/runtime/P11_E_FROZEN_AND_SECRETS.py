#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Phase 10: frozen guard hashes and production-source secret scan."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "P11_E_FROZEN_AND_SECRETS.evidence.json"
ROOT = HERE.parents[3]

FROZEN = {
    "apps/api/src/auth/session.guard.ts":
        "ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de",
    "apps/api/src/platform/platform.guard.ts":
        "1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81",
}

PATTERNS = [
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b"),
    re.compile(r"\bghp_[A-Za-z0-9]{20,}\b"),
    re.compile(
        r"(?i)(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*"
        r"['\"][^'\"]{24,}['\"]"),
]

ALLOWED = {
    "gcos_app_dev_only",
    "replace_with_random_32_byte_secret_local_dev_only",
    "local_admin_pw",
}

SCAN_DIRS = ["apps/api/src", "apps/web/src", "apps/worker/src",
             "packages/shared/src", "packages/contracts/src", "packages/scan-core/src",
             "scripts", "infrastructure/db"]


def sha256(rel: str) -> str:
    return hashlib.sha256((ROOT / rel).read_bytes()).hexdigest()


frozen_actual = {rel: sha256(rel) for rel in FROZEN}
frozen_failed = {rel: {"expected": exp, "actual": frozen_actual[rel]}
                 for rel, exp in FROZEN.items() if frozen_actual[rel] != exp}

files: list[Path] = []
for rel in SCAN_DIRS:
    base = ROOT / rel
    if not base.exists():
        continue
    for p in base.rglob("*"):
        if not p.is_file():
            continue
        if p.suffix not in {".ts", ".tsx", ".js", ".mjs", ".sql"}:
            continue
        if p.name.endswith((".test.ts", ".test.tsx", ".spec.ts")):
            continue
        files.append(p)

hits: list[dict] = []
for p in files:
    text = p.read_text(encoding="utf-8", errors="replace")
    for idx, line in enumerate(text.splitlines(), 1):
        if any(pattern.search(line) for pattern in PATTERNS):
            if any(token in line for token in ALLOWED):
                continue
            hits.append({"file": str(p.relative_to(ROOT)).replace("\\", "/"),
                         "line": idx, "text": line.strip()[:240]})

summary = {
    "result": "PASS" if not frozen_failed and not hits else "FAIL",
    "frozen": {
        "expected": FROZEN,
        "actual": frozen_actual,
        "matched": 0 if frozen_failed else len(FROZEN),
        "failed": frozen_failed,
    },
    "secret_scan": {
        "directories": SCAN_DIRS,
        "files_scanned": len(files),
        "hits": hits,
    },
}
OUT.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"result": summary["result"], "frozen_matched": summary["frozen"]["matched"],
                  "files_scanned": len(files), "hits": len(hits),
                  "evidence": str(OUT)}, ensure_ascii=False))
if summary["result"] != "PASS":
    raise SystemExit(1)
