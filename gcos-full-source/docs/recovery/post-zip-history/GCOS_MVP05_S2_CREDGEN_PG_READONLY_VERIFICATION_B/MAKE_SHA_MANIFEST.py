from __future__ import annotations

import hashlib
from pathlib import Path

OUT = Path(r"<AUTHORITY_WORKSPACE>/docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B")

FILES = [
    "FINAL_REPORT.md",
    "DATABASE_IDENTITY_REPORT.md",
    "ROLE_PERMISSION_REPORT.md",
    "RLS_SECURITY_REPORT.md",
    "CONNECTION_SECURITY_REPORT.md",
    "CREDGEN_PREREQUISITE_MATRIX.md",
    "QUERY_AUDIT.md",
    "ENVIRONMENT_REPORT.md",
    "ROLLBACK_AND_CLEANUP.md",
    "PRECHECK_SUMMARY_V3.txt",
    "FROZEN_BASELINE_CURRENT_V3.csv",
    "CREDGEN_FROZEN_CURRENT_V3.csv",
    "A_STAGE_MANIFEST_CURRENT_V3.csv",
    "ENV_CHECK_OUTPUT.txt",
    "CONFIG_NON_SECRET_FIELDS.txt",
    "DB_CONNECTION_META_V2.txt",
    "DB_RAW_RESULTS_V3.json",
    "EXPECTATION_SUMMARY_V2.txt",
    "VERIFICATION_EXPECTATIONS_V2.csv",
    "SEC14_PROBE.txt",
    "SECRET_SCAN_RESULT.txt",
]

lines = [
    "# GCOS-MVP05-S2-CREDGEN-POSTGRES-READONLY-VERIFICATION-B",
    "# SHA-256 of canonical delivered files except this manifest itself.",
]
for name in FILES:
    path = OUT / name
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    lines.append(f"{digest}  {name}")

(OUT / "SHA256SUMS.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"MANIFEST_ENTRIES={len(FILES)}")
