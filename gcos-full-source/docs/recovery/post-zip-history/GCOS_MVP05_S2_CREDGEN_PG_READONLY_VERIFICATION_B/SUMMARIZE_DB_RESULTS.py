from __future__ import annotations

import json
from pathlib import Path

OUT = Path(r"<AUTHORITY_WORKSPACE>/docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B")
data = json.loads((OUT / "DB_RAW_RESULTS_V2.json").read_text(encoding="utf-8"))
print("STATUS=" + str(data.get("status")))
for q in data.get("queries", []):
    print(f"--- {q['id']} rows={q['row_count']}")
    print("cols=" + repr(q["columns"]))
    for row in q["rows"][:30]:
        print(repr(row))
