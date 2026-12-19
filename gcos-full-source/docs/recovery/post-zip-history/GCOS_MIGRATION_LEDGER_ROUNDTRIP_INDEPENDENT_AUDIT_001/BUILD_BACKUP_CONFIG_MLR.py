#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build a short-path non-destructive backup config for the MLR audit round."""

from __future__ import annotations

import json
from pathlib import Path

BACKUP_SYSTEM = Path(r"<AUTHORITY_ROOT>/GCOS_BACKUP_SYSTEM")
OUT = Path(__file__).resolve().parent / "BACKUP_TEMP_CONFIG_MLR.json"
SNAPSHOT_ROOT = "I:/.gcos_mlr_snap"
STAGING_ROOT = "I:/.s9"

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
OUT.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"OUTPUT={OUT}")
print(f"STAGING_ROOT={STAGING_ROOT}")
print(f"REPLACED={','.join(sorted(changed))}")
