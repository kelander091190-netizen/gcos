from __future__ import annotations

import json
from pathlib import Path

BACKUP_SYSTEM = Path(r"<AUTHORITY_ROOT>/GCOS_BACKUP_SYSTEM")
SNAPSHOT_ROOT = "I:/.gcos_conv_snap_SECREPAIR_1741"
STAGING_ROOT = "I:/.s7"
OUTPUT = BACKUP_SYSTEM / "TEMP_CONFIG_SECREPAIR_20261201_1741.json"

config = json.loads((BACKUP_SYSTEM / "config.json").read_text(encoding="utf-8"))
config["staging_root"] = STAGING_ROOT

replacements = {
    "conversation_current": f"{SNAPSHOT_ROOT}/WORKBUDDY_CURRENT",
    "conversation_related": f"{SNAPSHOT_ROOT}/WORKBUDDY_RELATED",
    "conversation_automation": f"{SNAPSHOT_ROOT}/WORKBUDDY_AUTOMATION",
    "conversation_other_sessions": f"{SNAPSHOT_ROOT}/WORKBUDDY_OTHER_NON_GCOS",
}

changed: list[str] = []
for source in config["sources"]:
    sid = source.get("id")
    if sid in replacements:
        source["path"] = replacements[sid]
        changed.append(sid)

if set(changed) != set(replacements):
    raise SystemExit(f"SOURCE_REPLACEMENT_INCOMPLETE: {changed}")

OUTPUT.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"OUTPUT={OUTPUT}")
print(f"REPLACED_SOURCES={','.join(sorted(changed))}")
print(f"STAGING_ROOT={config['staging_root']}")
