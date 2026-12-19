from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
EVIDENCE = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_FINDINGS_REPAIR_001/evidence"
)

ROOTS = [
    Path("apps/api/src"),
    Path("apps/api/vitest.config.ts"),
    Path("apps/api/package.json"),
    Path(".env.example"),
    Path("package.json"),
    Path("pnpm-lock.yaml"),
]

rows: list[dict[str, object]] = []
for root in ROOTS:
    p = WORKSPACE / root
    if p.is_file():
        files = [p]
    elif p.is_dir():
        files = sorted(x for x in p.rglob("*") if x.is_file())
    else:
        continue
    for f in files:
        rel = f.relative_to(WORKSPACE).as_posix()
        rows.append(
            {
                "path": rel,
                "bytes": f.stat().st_size,
                "sha256": hashlib.sha256(f.read_bytes()).hexdigest(),
            }
        )

rows.sort(key=lambda r: str(r["path"]))
mode = sys.argv[1] if len(sys.argv) > 1 else "before"
if mode == "before":
    txt = EVIDENCE / "SOURCE_BASELINE_BEFORE.txt"
    js = EVIDENCE / "SOURCE_BASELINE_BEFORE.json"
elif mode == "after":
    txt = EVIDENCE / "SOURCE_BASELINE_AFTER.txt"
    js = EVIDENCE / "SOURCE_BASELINE_AFTER.json"
else:
    raise SystemExit(f"UNSUPPORTED_MODE={mode}")

txt.write_text(
    "\n".join(f"{r['sha256']}  {r['path']}" for r in rows) + "\n", encoding="utf-8"
)
js.write_text(
    json.dumps({"mode": mode, "files": rows}, ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8",
)
print(f"MODE={mode} FILES={len(rows)} OUTPUT={txt}")
