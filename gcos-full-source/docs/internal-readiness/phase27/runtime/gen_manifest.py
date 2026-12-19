"""Generate Phase27 SHA-256 manifest and delivery index."""
import hashlib
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent  # docs/internal-readiness/phase27


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


# All deliverables: reports + runtime evidence + diff + screenshots
files = []
for p in sorted(BASE.rglob("*")):
    if p.is_file() and p.name not in {"MANIFEST.sha256", "DELIVERY_INDEX.md"}:
        files.append(p)

lines = ["# Phase27 SHA-256 Manifest", "", f"文件数: {len(files)}", ""]
for p in files:
    rel = p.relative_to(BASE).as_posix()
    lines.append(f"{sha(p)}  {rel}")
(BASE / "MANIFEST.sha256").write_text("\n".join(lines) + "\n", encoding="utf-8")

reports = sorted(BASE.glob("PHASE27_*.md"))
