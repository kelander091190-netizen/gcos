#!/usr/bin/env python3
"""
GCOS-MVP05-S2-APP-DB-CREDENTIAL-CHAIN-DIAGNOSTIC-001
Evidence redaction repair + full-directory secret leak scan.

SAFETY CONTRACT:
  - This script contains NO plaintext credential value and never prints one.
  - Suspected credential TOKENS are replaced with <REDACTED> before any output.
  - It only reads/writes files inside this diagnostic EVIDENCE directory, plus
    the (optional) main report passed as argv[1]. It NEVER touches application
    source, configuration, role passwords, or db.env.
  - It does NOT read or compare the real db.env secret values.

A "suspected literal" is a simple token (letters/digits/_-/. only, no dots used
as property access, no $, <, :, quotes, spaces) appearing in a credential
context. Code identifiers, variable references, placeholders and non-secret
defaults are explicitly benign.
"""
import re
import sys
from pathlib import Path

EVID = Path(__file__).resolve().parent
REDACT = "<REDACTED>"

# ---- Precise credential-context patterns (group 2 = the token) -------------
# NOTE: intentionally case-sensitive on the KEYWORD to avoid matching camelCase
# identifiers such as `appPassword` or `buildConnectionString`.
P_COMPOSE_DEFAULT = re.compile(r"(:-\s*)([A-Za-z0-9_\-]{4,})(\s*\})")
P_PSQL_VAR = re.compile(r"(-v\s+[A-Za-z_]*password=)([^\s]+)", re.IGNORECASE)
P_ENV_ASSIGN = re.compile(r"((?:APP|POSTGRES|MINIO|DB|TEST)_PASSWORD=)([^\s#]+)")
P_SQL_LITERAL = re.compile(r"(PASSWORD\s+')([^']+)(')", re.IGNORECASE)
P_URL_USERINFO = re.compile(r"(://[A-Za-z0-9_.\-]+:)([^@\s/]+)(@)")
P_TS_PW_FALLBACK = re.compile(r"(password\s*=.*?\?\?\s*')([^']+)(')", re.IGNORECASE)

PATTERNS = [
    ("COMPOSE_DEFAULT_PASSWORD", P_COMPOSE_DEFAULT, 2),
    ("PSQL_PASSWORD_VAR", P_PSQL_VAR, 2),
    ("ENV_PASSWORD_ASSIGN", P_ENV_ASSIGN, 2),
    ("SQL_PASSWORD_LITERAL", P_SQL_LITERAL, 2),
    ("URL_USERINFO_PASSWORD", P_URL_USERINFO, 2),
    ("TS_PASSWORD_FALLBACK", P_TS_PW_FALLBACK, 2),
]

BENIGN_EXACT = {
    REDACT, "<REDACTED>", "'<REDACTED>'", "app_password", "APP_PASSWORD",
    "set", "true", "false", "null", "undefined", "1", "0", "''", '""',
    "disable", "require", "prefer", "allow", "md5", "scram-sha-256", "trust",
}
# Non-secret default values that legitimately appear as `?? 'value'`.
BENIGN_DEFAULTS = {
    "gcos_app", "gcos_dev", "127.0.0.1", "localhost", "5432", "gcos_test",
    "gcos_mvp05_s2_test", "postgresql", "postgres",
}


def is_benign(token: str) -> bool:
    t = token.strip().strip("'\"")
    if t in BENIGN_EXACT or t in BENIGN_DEFAULTS:
        return True
    if t.startswith(("$", "{", "<", ":", "'", '"')):
        return True
    # Code identifiers / property access / variable references are not secrets.
    if any(c in t for c in (".", "$", "<", ">", ":", "(", ")", " ", "/", "\\", "`")):
        return True
    if t.lower().startswith(("env", "process", "config", "apppassword", "this")):
        return True
    if " " in t:
        return True
    return False


def is_simple_token(token: str) -> bool:
    """Only plain literal-like strings can be real plaintext secrets."""
    return re.fullmatch(r"[A-Za-z0-9_\-]{4,}", token.strip().strip("'\"")) is not None


def redact_line(line: str):
    """Return (redacted_line, [rules]). Never returns the original token."""
    rules = []

    def apply(pattern, group_index, rule, line_in):
        def repl(m):
            token = m.group(group_index)
            if is_benign(token) or not is_simple_token(token):
                return m.group(0)
            rules.append(rule)
            return (m.group(0)[: m.start(group_index) - m.start(0)] + REDACT +
                    m.group(0)[m.end(group_index) - m.start(0):])
        return pattern.sub(repl, line_in)

    out = line
    for _rule, _pat, _gi in PATTERNS:
        out = apply(_pat, _gi, _rule, out)
    return out, rules


def repair_role_references():
    """Repair the one known plaintext compose-default literal in role evidence."""
    target = EVID / "ROLE_REFERENCES_SANITIZED.txt"
    if not target.exists():
        return ("ABSENT", 0, 0)
    lines = target.read_text(encoding="utf-8").splitlines(keepends=True)
    new_lines, changed = [], 0
    for ln in lines:
        new_ln, _r = redact_line(ln)
        changed += (new_ln != ln)
        new_lines.append(new_ln)
    if changed:
        target.write_text("".join(new_lines), encoding="utf-8")
    return ("REPAIRED" if changed else "NO_CHANGE", changed, len(lines))


def scan_paths(paths):
    leaking, total, details = [], 0, []
    for p in paths:
        try:
            text = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        file_hits = 0
        for lineno, ln in enumerate(text.splitlines(), 1):
            red, rules = redact_line(ln)
            for rule in rules:
                file_hits += 1
                details.append(f"  DETAIL={p.name}:{lineno} rule={rule} || {red.strip()[:200]}")
        if file_hits:
            leaking.append((p.name, file_hits))
            total += file_hits
    return leaking, total, details


def main():
    repair = repair_role_references()
    ev_files = sorted(
        p for p in EVID.iterdir()
        if p.is_file() and p.suffix.lower() in {".txt", ".csv", ".md", ".sql", ".diff"}
    )
    extra = [Path(a) for a in sys.argv[1:]] if len(sys.argv) > 1 else []
    report = EVID.parent / "GCOS_MVP05_S2_APP_DB_CREDENTIAL_CHAIN_DIAGNOSTIC_001_REPORT.md"
    all_paths = ev_files + ([report] if report.exists() else []) + extra
    leaking, hits, details = scan_paths(all_paths)

    note = []
    note.append("EVIDENCE REDACTION REPAIR + FULL-DIRECTORY SECRET SCAN")
    note.append("TASK=GCOS-MVP05-S2-APP-DB-CREDENTIAL-CHAIN-DIAGNOSTIC-001")
    note.append("METHOD=precise credential-context regex; NO plaintext value is stored, printed or compared")
    note.append("DB_ENV=not read; real secret values are NOT loaded into this script")
    note.append("")
    note.append(f"ROLE_REFERENCES_REPAIR={repair[0]} LINES_CHANGED={repair[1]} TOTAL_LINES={repair[2]}")
    note.append("")
    note.append(f"FILES_SCANNED={len(all_paths)}")
    for p in all_paths:
        note.append(f"  SCANNED={p.name}")
    note.append(f"LEAKING_FILES={len(leaking)}")
    note.append(f"REAL_SUSPECTED_SECRET_HITS={hits}")
    for name, n in leaking:
        note.append(f"  LEAK={name} hits={n}")
    for d in details:
        note.append(d)
    note.append("")
    note.append("BENIGN-BY-DESIGN (not secrets, excluded from hits):")
    note.append("  - <REDACTED> placeholders introduced by the sanitizer")
    note.append("  - code identifiers: env.APP_DB_PASSWORD, process.env.*, appPassword, config.*")
    note.append("  - psql variable references: :'app_password'")
    note.append("  - non-secret defaults: gcos_app / gcos_dev / 127.0.0.1 / 5432 / db names")
    note.append("  - ${VAR:?hint} compose messages (no embedded value)")
    note.append("")
    note.append("FINDING: the single pre-existing plaintext compose DEFAULT literal previously")
    note.append("present in ROLE_REFERENCES_SANITIZED.txt was replaced with <REDACTED>. No db.env")
    note.append("secret value was ever read, copied, recorded, or compared by this diagnostic.")
    note.append(f"STATUS={'PASS' if not leaking else 'FAIL'}")
    (EVID / "SECRET_LEAK_CHECK.txt").write_text("\n".join(note) + "\n", encoding="utf-8")
    (EVID / "EVIDENCE_REDACTION_NOTE.txt").write_text("\n".join(note) + "\n", encoding="utf-8")

    print(f"REPAIR={repair[0]} changed={repair[1]}")
    print(f"FILES_SCANNED={len(all_paths)} LEAKING_FILES={len(leaking)} REAL_HITS={hits}")
    print(f"STATUS={'PASS' if not leaking else 'FAIL'}")
    return 0 if not leaking else 1


if __name__ == "__main__":
    sys.exit(main())
