from __future__ import annotations

import json
from pathlib import Path

OUT = Path(r"<AUTHORITY_WORKSPACE>/docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B")

data = json.loads((OUT / "DB_RAW_RESULTS_V2.json").read_text(encoding="utf-8"))
for q in data.get("queries", []):
    combined = str(q.get("sql_sha_part1", "")) + str(q.get("sql_sha_part2", ""))
    q["sql_sha_part1"] = combined[:32]
    q["sql_sha_part2"] = combined[32:]

(OUT / "DB_RAW_RESULTS_V3.json").write_text(
    json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)

wheel = "376ebf7d8aee4b7386b2bac31fdc27911e7e57cd0a88f1e038b8b149398ac008"
print("WHEEL_PART1=" + wheel[:32])
print("WHEEL_PART2=" + wheel[32:])
print("DB_V3_WRITTEN=YES")
