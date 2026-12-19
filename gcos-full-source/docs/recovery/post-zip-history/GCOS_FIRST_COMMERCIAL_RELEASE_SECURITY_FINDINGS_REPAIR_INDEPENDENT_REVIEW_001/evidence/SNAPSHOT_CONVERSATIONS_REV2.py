from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

SNAPSHOT_ROOT = Path(r"I:/.gcos_conv_snap_REV2_1805")
SOURCE_ROOT = Path(r"<USER_HOME>/.workbuddy/projects")

SOURCES = {
    "WORKBUDDY_CURRENT": SOURCE_ROOT / "e-AI智能-2026-11-27-22-41-29",
    "WORKBUDDY_RELATED": SOURCE_ROOT / "e-AI智能-2026-11-27-22-41-17",
    "WORKBUDDY_AUTOMATION": SOURCE_ROOT / "e-AI智能-automation-2026-11-28-00-50-26",
    "WORKBUDDY_OTHER_NON_GCOS": SOURCE_ROOT / "c-Users-Administrator-WorkBuddy-2026-09-28-23-55-03",
}

EVIDENCE = Path(
    r"<AUTHORITY_WORKSPACE>/docs/recovery/post-zip-history/"
    r"GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_FINDINGS_REPAIR_INDEPENDENT_REVIEW_001/evidence"
)

summary: dict[str, dict[str, object]] = {}
for label, source in SOURCES.items():
    target = SNAPSHOT_ROOT / label
    target.mkdir(parents=True, exist_ok=True)
    copied = 0
    skipped: list[str] = []
    hashes: list[dict[str, object]] = []
    if not source.is_dir():
        skipped.append("SOURCE_DIRECTORY_MISSING")
    else:
        for path in sorted(source.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(source)
            dest = target / rel
            try:
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, dest)
                raw = dest.read_bytes()
                hashes.append(
                    {
                        "relative_path": rel.as_posix(),
                        "bytes": len(raw),
                        "sha256": hashlib.sha256(raw).hexdigest(),
                    }
                )
                copied += 1
            except Exception as exc:
                skipped.append(f"{rel.as_posix()}|{type(exc).__name__}")

    summary[label] = {
        "source": str(source),
        "snapshot": str(target),
        "copied": copied,
        "skipped_count": len(skipped),
        "skipped": skipped,
        "hashes": hashes,
    }

payload = {
    "task": "GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-INDEPENDENT-REVIEW-001",
    "purpose": "STABLE_CONVERSATION_SNAPSHOT_FOR_BACKUP",
    "stage": "POST_INDEPENDENT_REVIEW_MANDATORY_BACKUP",
    "secret_values_read": False,
    "sources": summary,
}
(EVIDENCE / "CONVERSATION_SNAPSHOT_MANIFEST_REV2.json").write_text(
    json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
)

lines = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-INDEPENDENT-REVIEW-001",
    "PURPOSE: STABLE_CONVERSATION_SNAPSHOT_FOR_BACKUP",
    "STAGE: POST_INDEPENDENT_REVIEW_MANDATORY_BACKUP",
    "SECRET_VALUES_READ: NO",
]
for label, data in summary.items():
    lines.append(
        f"{label}: copied={data['copied']} skipped={data['skipped_count']} target={data['snapshot']}"
    )
(EVIDENCE / "CONVERSATION_SNAPSHOT_MANIFEST_REV2.txt").write_text(
    "\n".join(lines) + "\n", encoding="utf-8"
)

print(f"SNAPSHOT_ROOT={SNAPSHOT_ROOT}")
for label, data in summary.items():
    print(f"{label}: copied={data['copied']} skipped={data['skipped_count']}")
