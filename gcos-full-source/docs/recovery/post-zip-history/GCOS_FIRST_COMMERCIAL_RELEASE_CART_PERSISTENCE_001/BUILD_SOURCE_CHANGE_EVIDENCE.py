from __future__ import annotations

import csv
import difflib
import hashlib
from pathlib import Path

ROOT = Path(r"<AUTHORITY_WORKSPACE>")
OUT = ROOT / "docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_CART_PERSISTENCE_001"
SNAPSHOT = Path(
    r"<BACKUP_ROOT>/GCOS_BACKUP_20261201_032028/project_workspace/GCOS_WORKSPACE_20261127"
)
BASELINE = OUT / "BASELINE_SOURCE_SHA256.csv"
FILES = [
    "apps/api/src/cart/cart.module.ts",
    "apps/api/src/cart/cart.postgres.ts",
    "apps/api/src/cart/cart.domain.check.mjs",
    "apps/api/src/cart/cart.postgres.test.ts",
]


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().lower()


def main() -> None:
    original = {row["file"]: row["sha256"] for row in csv.DictReader(BASELINE.open(encoding="utf-8"))}
    rows = []
    diff_lines = [
        "# Cart Persistence Source Change Diff",
        "# before = GCOS_BACKUP_20261201_032028 / baseline SHA; after = current workspace",
        "",
    ]
    for rel in FILES:
        before_path = SNAPSHOT / rel
        after_path = ROOT / rel
        before_sha = sha(before_path)
        after_sha = sha(after_path)
        if before_sha != original[rel]:
            raise RuntimeError("snapshot baseline mismatch: " + rel)
        rows.append(
            {
                "file": rel,
                "before_sha256": before_sha,
                "after_sha256": after_sha,
                "status": "CHANGED" if before_sha != after_sha else "UNCHANGED",
            }
        )
        before = before_path.read_text(encoding="utf-8").splitlines(keepends=True)
        after = after_path.read_text(encoding="utf-8").splitlines(keepends=True)
        diff_lines.extend(
            difflib.unified_diff(
                before,
                after,
                fromfile="a/" + rel,
                tofile="b/" + rel,
                n=3,
            )
        )
        diff_lines.append("")

    with (OUT / "SOURCE_CHANGE_SHA256.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=["file", "before_sha256", "after_sha256", "status"])
        writer.writeheader()
        writer.writerows(rows)

    (OUT / "SOURCE_CHANGE_DIFF.txt").write_text("\n".join(diff_lines) + "\n", encoding="utf-8")
    print("SOURCE_FILES", len(rows))
    print("CHANGED", sum(1 for row in rows if row["status"] == "CHANGED"))
    print("UNCHANGED", sum(1 for row in rows if row["status"] == "UNCHANGED"))


if __name__ == "__main__":
    main()
