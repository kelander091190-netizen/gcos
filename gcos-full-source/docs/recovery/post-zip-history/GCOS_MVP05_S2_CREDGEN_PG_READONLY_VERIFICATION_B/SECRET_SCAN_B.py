from __future__ import annotations

import re
from pathlib import Path

OUT = Path(r"<AUTHORITY_WORKSPACE>/docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B")

RE_SQL_LITERAL = re.compile(r"PASSWORD\s+'([^']*)'", re.I)
RE_ENV_ASSIGN = re.compile(
    r"^[ \t]*(?:export[ \t]+)?([A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|PRIVATE_KEY)[A-Z0-9_]*)[ \t]*=[ \t]*(.+?)[ \t]*$",
    re.MULTILINE,
)
RE_PROSE_PW = re.compile(r"\b(?:password|passwd|pwd)\b\s*[:=]\s*([^\s|,\uff0c\u3002\uff1b;]{8,})", re.I)
RE_SCRAM = re.compile(r"SCRAM-SHA-256\$\d+:([A-Za-z0-9+/=]{8,})\$([A-Za-z0-9+/=]{8,}):([A-Za-z0-9+/=]{8,})")
RE_LONG_B64 = re.compile(r"[A-Za-z0-9+/]{40,}={0,2}")
BENIGN = {
    "redacted", "none", "null", "true", "false", "no", "yes", "off", "on",
    "gcos_app", "gcos_test_admin", "gcos_test_app", "gcos_mvp05_s2_test",
    "app_password", "postgres_password", "password_source", "password_value_printed",
    "scram-sha-256", "pwd", "all", "error",
}


def benign(value: str) -> bool:
    v = value.strip()
    low = v.lower()
    if not v or low in BENIGN:
        return True
    if "REDACTED" in v.upper() or v.startswith(("<", "...", "\u2026", "'", '"', "${", ":'")):
        return True
    if "/" in v or "\\" in v or v.startswith("http"):
        return True
    if re.fullmatch(r"[0-9a-fA-F]{40}|[0-9a-fA-F]{64}", v):
        return True
    if re.fullmatch(r"[A-Za-z0-9_.\-]+", v) and not (re.search(r"[A-Z]", v) and re.search(r"\d", v)):
        return True
    return False


def scan(path: Path) -> list[tuple[str, str, int]]:
    text = path.read_text(encoding="utf-8", errors="replace")
    hits: list[tuple[str, str, int]] = []
    for pattern, rule in (
        (RE_SQL_LITERAL, "SQL_PASSWORD_LITERAL"),
        (RE_ENV_ASSIGN, "ENV_PASSWORD_ASSIGN"),
        (RE_PROSE_PW, "PROSE_PASSWORD"),
    ):
        for m in pattern.finditer(text):
            value = m.group(1) if rule != "ENV_PASSWORD_ASSIGN" else m.group(2)
            if not benign(value) and len(value.strip()) >= 8:
                hits.append((rule, str(len(value.strip())), m.start()))
    for m in RE_SCRAM.finditer(text):
        hits.append(("SCRAM_VERIFIER", str(len(m.group(0))), m.start()))
    for m in RE_LONG_B64.finditer(text):
        value = m.group(0)
        if benign(value):
            continue
        if re.search(r"[A-Z]", value) and re.search(r"\d", value):
            hits.append(("LONG_BASE64_BLOB", str(len(value)), m.start()))
    return hits


CANONICAL = [
    "FINAL_REPORT.md", "DATABASE_IDENTITY_REPORT.md", "ROLE_PERMISSION_REPORT.md",
    "RLS_SECURITY_REPORT.md", "CONNECTION_SECURITY_REPORT.md",
    "CREDGEN_PREREQUISITE_MATRIX.md", "QUERY_AUDIT.md", "ENVIRONMENT_REPORT.md",
    "ROLLBACK_AND_CLEANUP.md", "PRECHECK_SUMMARY_V3.txt",
    "FROZEN_BASELINE_CURRENT_V3.csv", "CREDGEN_FROZEN_CURRENT_V3.csv",
    "A_STAGE_MANIFEST_CURRENT_V3.csv", "ENV_CHECK_OUTPUT.txt",
    "CONFIG_NON_SECRET_FIELDS.txt", "DB_CONNECTION_META_V2.txt",
    "DB_RAW_RESULTS_V3.json", "EXPECTATION_SUMMARY_V2.txt",
    "VERIFICATION_EXPECTATIONS_V2.csv", "SEC14_PROBE.txt",
]


def main() -> None:
    files = [OUT / name for name in CANONICAL if (OUT / name).exists()]
    total = 0
    lines = [
        "# B STAGE SECRET SCAN — CANONICAL FINAL FILES",
        "SCAN_TARGETS=" + str(len(files)),
        "EXCLUDED: superseded V1/V2 hash-segment iterations and SHA256SUMS.txt",
        "",
    ]
    for path in files:
        hits = scan(path)
        total += len(hits)
        if hits:
            for rule, length, offset in hits:
                lines.append(f"HIT file={path.name} rule={rule} len={length} offset={offset}")
        else:
            lines.append(f"CLEAN file={path.name}")
    lines += ["", f"TOTAL_HITS={total}", f"RESULT={'PASS' if total == 0 else 'REVIEW_REQUIRED'}"]
    (OUT / "SECRET_SCAN_RESULT_FINAL.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"TOTAL_HITS={total}")
    print(lines[-1])


if __name__ == "__main__":
    main()
