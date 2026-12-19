"""Build the source-file manifest for the SINGLE-FILE audit export.
READ-ONLY. Defines the Phase27-relevant scope explicitly and de-duplicates by
absolute path. Emits manifest JSON for the writer script. No content written here.
"""
from __future__ import annotations
import hashlib
import json
import os
import struct
from datetime import datetime
from pathlib import Path

WS = Path("<AUTHORITY_WORKSPACE>")
BK = Path("<BACKUP_ROOT>/GCOS_BACKUP_20261211_141434")
OUT = Path(__file__).resolve().parent

TEXT_EXT = {".md", ".txt", ".json", ".log", ".csv", ".sql", ".ts", ".tsx",
            ".js", ".jsx", ".mjs", ".cjs", ".py", ".yaml", ".yml", ".diff",
            ".sha256", ".env", ".example"}
BINARY_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}

def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(65536), b""):
            h.update(c)
    return h.hexdigest()

def png_size(p: Path):
    try:
        with open(p, "rb") as f:
            head = f.read(24)
        if head[:8] == b"\x89PNG\r\n\x1a\n" and head[12:16] == b"IHDR":
            return struct.unpack(">II", head[16:24])
    except Exception:
        pass
    return (None, None)

files: dict[str, dict] = {}

def add(p: Path, group: str):
    if not p.exists() or not p.is_file():
        return
    key = str(p.resolve()).lower()
    n = p.name.lower()
    ext = p.suffix.lower()
    # skip obvious build/dep artifacts if any path slipped in
    parts = set(str(p).replace("\\", "/").split("/"))
    if "node_modules" in parts or any(x.startswith(".next") for x in parts) or "dist" in parts:
        return
    if ext in TEXT_EXT or n in {"manifest.sha256"} or ext == "":
        kind = "TEXT"
    elif ext in BINARY_EXT:
        kind = "BINARY"
    else:
        kind = "OTHER"
    if key in files:
        files[key]["groups"].append(group)
        return
    st = p.stat()
    rec = {
        "path": str(p), "name": p.name, "ext": ext or "(none)",
        "size": st.st_size, "mtime": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
        "sha256": sha256(p) if st.st_size <= 30_000_000 else "SKIPPED_LARGE_HASH",
        "kind": kind, "groups": [group],
    }
    if kind == "BINARY" and ext == ".png":
        w, h = png_size(p)
        rec["resolution"] = f"{w}x{h}" if w else "UNKNOWN"
    files[key] = rec

# ---- Group A: entire Phase27 delivery tree (recursive) ----
p27 = WS / "docs/internal-readiness/phase27"
for p in sorted(p27.rglob("*")):
    add(p, "A_PHASE27_DELIVERY")

# ---- Group B: current W3 / website source (recursive) ----
for d in ["apps/web/src/lib/w3", "apps/web/src/components/w3",
          "apps/web/src/app/dashboard/website", "apps/web/src/app/(buyer)/w",
          "apps/api/src/website"]:
    base = WS / d
    if base.exists():
        for p in sorted(base.rglob("*")):
            add(p, "B_CURRENT_W3_SOURCE")
for f in ["apps/web/src/lib/api-client.ts", "apps/web/src/lib/api-endpoints.ts",
          "apps/web/vitest.config.ts"]:
    add(WS / f, "B_CURRENT_W3_SOURCE")

# ---- Group C: pre-change backup source (corresponding files) ----
bk_src = BK / "source_code"
for rel in ["apps/web/src/lib/w3/render.tsx", "apps/web/src/lib/w3/session.ts",
            "apps/web/src/lib/w3/api.ts", "apps/web/src/lib/api-client.ts",
            "apps/web/src/components/w3/EditorApp.tsx", "apps/web/src/components/w3/TopBar.tsx",
            "apps/web/src/components/w3/Chrome.tsx", "apps/web/src/components/w3/PublicSite.tsx",
            "apps/web/src/app/(buyer)/w/[slug]/page.tsx",
            "apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx",
            "apps/web/src/app/dashboard/website/templates/page.tsx",
            "apps/api/src/auth/session.guard.ts", "apps/api/src/platform/platform.guard.ts",
            "packages/contracts/src/payment-state-machine.ts"]:
    add(bk_src / rel, "C_BACKUP_BEFORE")
# backup meta / reports
for rel in ["GCOS_BACKUP_REPORT.md", "manifests/RESTORE_SAMPLE.json",
            "manifests/BACKUP_META.json", "manifests/SOURCE_INDEX.json"]:
    add(BK / rel, "C_BACKUP_BEFORE")

# ---- Group D: current freeze files + cross-phase security/DB context ----
for rel in ["apps/api/src/auth/session.guard.ts", "apps/api/src/platform/platform.guard.ts",
            "packages/contracts/src/payment-state-machine.ts"]:
    add(WS / rel, "D_FREEZE_CURRENT")
for rel in ["docs/internal-readiness/phase25/PHASE25_DATABASE_RLS_REPORT.md",
            "docs/internal-readiness/phase25/PHASE25_SECURITY_REGRESSION.md",
            "docs/internal-readiness/phase26/PHASE26_DATABASE_RLS_REPORT.md",
            "docs/internal-readiness/phase26/PHASE26_SECURITY_REGRESSION.md",
            "docs/internal-readiness/phase23/PHASE23_RLS_TENANT_ISOLATION_REPORT.md"]:
    add(WS / rel, "D_SECURITY_CONTEXT")

recs = sorted(files.values(), key=lambda r: (r["groups"][0], r["path"].lower()))
(OUT / "singlefile_manifest.json").write_text(json.dumps(recs, ensure_ascii=False, indent=2), encoding="utf-8")

from collections import Counter
kc = Counter(r["kind"] for r in recs)
gc = Counter(g for r in recs for g in set(r["groups"]))
ec = Counter(r["ext"] for r in recs)
print("TOTAL_FILES:", len(recs))
print("KIND:", dict(kc))
print("GROUPS:", dict(gc))
print("BY_EXT:", dict(ec))
print("TEXT_BYTES:", sum(r["size"] for r in recs if r["kind"]=="TEXT"))
print("BINARY_COUNT:", kc.get("BINARY",0))
# duplicate detection
byhash = {}
for r in recs:
    byhash.setdefault(r["sha256"], []).append(r["path"])
dups = {h: ps for h, ps in byhash.items() if len(ps) > 1}
print("DUPLICATE_HASH_GROUPS:", len(dups))
for h, ps in list(dups.items())[:10]:
    print("  DUP:", h[:12], [Path(x).name for x in ps])
byname = {}
for r in recs:
    byname.setdefault(r["name"], []).append((r["path"], r["sha256"]))
same_name_diff = {n: v for n, v in byname.items() if len(set(s for _, s in v)) > 1}
print("SAME_NAME_DIFF_CONTENT:", len(same_name_diff))
for n, v in list(same_name_diff.items())[:12]:
    print("  NAME:", n, len(v), "copies")
